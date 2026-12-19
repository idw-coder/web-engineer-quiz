// 本番のクイズ一覧を、AIエージェント用API（GET /api/agent/quizzes）から全件取得する。
//
// 使い方: pnpm quiz:list --category <slug> [--out <file>]
//
// トークンはリポジトリ直下の .env.agent（環境変数 QUIZ_AGENT_ENV_FILE で変更可）から読む。
// 作成手順は docs/technical/agent-quiz-api.md。
// - .env.agent は .gitignore の .env* で除外済み
// - Next.js が自動で読む名前（.env / .env.local / .env.<mode> / .env.<mode>.local）ではないので、
//   トークンがサーバーの環境変数に入ることはない
// トークンは標準出力にも標準エラーにも出さない。エラーメッセージにも値を含めない。
import { open, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_URL } from '../src/lib/site.ts';

export const TOKEN_KEY = 'QUIZ_AGENT_TOKEN';
export const DEFAULT_ENV_FILE = fileURLToPath(new URL('../.env.agent', import.meta.url));
export const PAGE_LIMIT = 100;
const MAX_PAGES = 1000;

const USAGE = 'Usage: pnpm quiz:list --category <slug> [--out <file>]';

const DOCS_HINT = '詳しい手順: docs/technical/agent-quiz-api.md の「トークンの発行と設定」';

export class CliError extends Error {
  constructor(message, { showUsage = false } = {}) {
    super(message);
    this.name = 'CliError';
    this.showUsage = showUsage;
  }
}

function usageError(message) {
  return new CliError(message, { showUsage: true });
}

/** コマンド引数を解析する。不正なら CliError を投げる */
export function parseArgs(argv) {
  const options = { category: null, out: null, help: false };
  const args = argv[0] === '--' ? argv.slice(1) : argv;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }

    const eq = arg.indexOf('=');
    const name = eq >= 0 ? arg.slice(0, eq) : arg;

    if (name !== '--category' && name !== '--out') {
      throw usageError(`不明な引数です: ${arg}`);
    }

    let value;
    if (eq >= 0) {
      value = arg.slice(eq + 1);
    } else {
      value = args[i + 1];
      i++;
    }

    if (value === undefined || value === '' || value.startsWith('--')) {
      throw usageError(`${name} に値を指定してください`);
    }

    const key = name.slice(2);
    if (options[key] !== null) {
      throw usageError(`${name} は1回だけ指定してください`);
    }
    options[key] = value;
  }

  if (!options.help && options.category === null) {
    throw usageError('--category は必須です');
  }

  return options;
}

/**
 * 接続先のURLを検証し、末尾の / を除いたオリジンを返す。
 * https 以外は http://localhost だけ許可する。
 */
export function resolveBaseUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new CliError(`接続先のURLが不正です: ${raw}`);
  }

  const isLocalhostHttp = url.protocol === 'http:' && url.hostname === 'localhost';
  if (url.protocol !== 'https:' && !isLocalhostHttp) {
    throw new CliError(`接続先は https にしてください（http は localhost だけ許可）: ${url.origin}`);
  }

  if (url.username || url.password) {
    throw new CliError('接続先のURLにユーザー名やパスワードを含めないでください');
  }

  if (url.pathname !== '/' || url.search || url.hash) {
    throw new CliError(`接続先にはオリジンだけを指定してください（例: https://example.com）: ${raw}`);
  }

  return url.origin;
}

export function buildPageUrl(baseUrl, category, cursor) {
  const url = new URL('/api/agent/quizzes', baseUrl);
  url.searchParams.set('category', category);
  url.searchParams.set('limit', String(PAGE_LIMIT));
  if (cursor !== null) {
    url.searchParams.set('cursor', cursor);
  }
  return url.toString();
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 1ページ分のレスポンス本文の形を確認する。不正なら CliError を投げる */
export function validatePage(body) {
  if (!isPlainObject(body)) {
    throw new CliError('レスポンスがJSONオブジェクトではありません');
  }
  if (!isPlainObject(body.category) || typeof body.category.id !== 'number') {
    throw new CliError('レスポンスに category がありません');
  }
  if (!Array.isArray(body.quizzes) || !body.quizzes.every((quiz) => isPlainObject(quiz) && typeof quiz.id === 'number')) {
    throw new CliError('レスポンスの quizzes が配列ではありません');
  }
  if (body.next_cursor !== null && (typeof body.next_cursor !== 'string' || body.next_cursor === '')) {
    throw new CliError('レスポンスの next_cursor が不正です');
  }
  return body;
}

/** 全ページを1つの結果にまとめる。カテゴリーの食い違いやクイズの重複があれば CliError を投げる */
export function mergePages(pages, fetchedAt) {
  if (pages.length === 0) {
    throw new CliError('ページを1つも取得していません');
  }

  const category = pages[0].category;
  const seen = new Set();
  const quizzes = [];

  for (const page of pages) {
    if (page.category.id !== category.id) {
      throw new CliError('ページによってカテゴリーが異なります');
    }
    for (const quiz of page.quizzes) {
      if (seen.has(quiz.id)) {
        throw new CliError(`同じクイズが複数のページに含まれています: id=${quiz.id}`);
      }
      seen.add(quiz.id);
      quizzes.push(quiz);
    }
  }

  return { category, fetched_at: fetchedAt, count: quizzes.length, quizzes };
}

function shellQuote(value) {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

/** トークンのファイルのパス。QUIZ_AGENT_ENV_FILE があればそれを、なければリポジトリ直下の .env.agent を使う */
export function resolveEnvFilePath(env = process.env) {
  return env.QUIZ_AGENT_ENV_FILE ? path.resolve(env.QUIZ_AGENT_ENV_FILE) : DEFAULT_ENV_FILE;
}

/**
 * .env.agent の内容からトークンを取り出す。不正なら CliError を投げる（メッセージに値は含めない）。
 * 書式は QUIZ_AGENT_TOKEN=qz_... の1行。空行、# で始まる行、ほかのキーの行は無視する。
 */
export function parseTokenFile(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const found = [];

  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;

    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const rawKey = line.slice(0, eq);
    if (rawKey.trim().replace(/^export\s+/, '') !== TOKEN_KEY) continue;

    if (rawKey !== TOKEN_KEY) {
      throw new CliError(
        `${index + 1}行目: ${TOKEN_KEY}=qz_... の形で書いてください（行頭の export や、= の前後の空白は使えません）`,
      );
    }
    found.push({ lineNumber: index + 1, value: line.slice(eq + 1) });
  }

  if (found.length === 0) {
    throw new CliError(`${TOKEN_KEY} がありません。${TOKEN_KEY}=qz_... の1行を書いてください`);
  }
  if (found.length > 1) {
    const lineNumbers = found.map((entry) => entry.lineNumber).join('・');
    throw new CliError(`${TOKEN_KEY} が複数あります（${lineNumbers}行目）。1行だけにしてください`);
  }

  const { lineNumber, value } = found[0];
  if (value.startsWith('"') || value.startsWith("'")) {
    throw new CliError(`${lineNumber}行目: ${TOKEN_KEY} の値を引用符で囲まないでください`);
  }
  if (!/^[\x21-\x7e]+$/.test(value)) {
    throw new CliError(`${lineNumber}行目: ${TOKEN_KEY} の値が空か、空白・改行などを含んでいます`);
  }
  if (!value.startsWith('qz_')) {
    throw new CliError(`${lineNumber}行目: ${TOKEN_KEY} の値が qz_ で始まっていません`);
  }
  return value;
}

/** ファイルの権限が所有者だけに限られている（グループとその他の権限ビットがすべて0）なら true */
export function isPrivateFileMode(mode) {
  return (mode & 0o077) === 0;
}

async function loadFile(filePath) {
  const handle = await open(filePath, 'r');
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) {
      throw Object.assign(new Error('通常のファイルではありません'), { code: 'ENOTFILE' });
    }
    return { mode: stats.mode, text: await handle.readFile('utf8') };
  } finally {
    await handle.close();
  }
}

/**
 * トークンのファイルを読み、権限と内容を確認してトークンを返す。
 * load は { mode, text } を返す関数で、テストでは差し替える
 */
export async function readTokenFile(filePath = resolveEnvFilePath(), load = loadFile) {
  let file;
  try {
    file = await load(filePath);
  } catch (error) {
    const code = typeof error?.code === 'string' ? `（${error.code}）` : '';
    throw new CliError(`トークンのファイルを読めませんでした${code}: ${filePath}
新しく発行するときは、次のコマンドで作成し、ハッシュ値を本番の .env に設定してください（値は画面に出ない）。

  (umask 077; printf '${TOKEN_KEY}=qz_%s\\n' "$(openssl rand -hex 32)" > ${shellQuote(filePath)})

${DOCS_HINT}`);
  }

  if (!isPrivateFileMode(file.mode)) {
    const mode = (file.mode & 0o777).toString(8).padStart(3, '0');
    throw new CliError(`${filePath} の権限（${mode}）では所有者以外もアクセスできます。次のコマンドで所有者だけが読み書きできるようにしてください。

  chmod 600 ${shellQuote(filePath)}`);
  }

  try {
    return parseTokenFile(file.text);
  } catch (error) {
    if (error instanceof CliError) {
      throw new CliError(`${filePath}: ${error.message}\n\n${DOCS_HINT}`);
    }
    throw error;
  }
}

async function fetchPage(url, token, fetchImpl) {
  let response;
  try {
    response = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      redirect: 'error',
    });
  } catch (error) {
    const cause = error?.cause?.message ?? error?.message ?? String(error);
    throw new CliError(`通信に失敗しました: ${cause}`);
  }

  const text = await response.text();

  if (!response.ok) {
    let detail = text.slice(0, 500);
    try {
      const parsed = JSON.parse(text);
      if (isPlainObject(parsed) && typeof parsed.error === 'string') detail = parsed.error;
    } catch {
      // 本文がJSONでなければ先頭だけをそのまま出す
    }
    const retryAfter = response.headers.get('retry-after');
    const suffix = retryAfter ? `（Retry-After: ${retryAfter}秒）` : '';
    throw new CliError(`HTTP ${response.status}: ${detail}${suffix}`);
  }

  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new CliError('レスポンスがJSONとして読めません');
  }
  return validatePage(body);
}

/** next_cursor が null になるまで全ページを取得する。1ページでも失敗したら CliError を投げる */
export async function fetchAllPages({ baseUrl, category, token, fetchImpl = fetch }) {
  const pages = [];
  const usedCursors = new Set();
  let cursor = null;

  for (let pageIndex = 0; pageIndex < MAX_PAGES; pageIndex++) {
    let page;
    try {
      page = await fetchPage(buildPageUrl(baseUrl, category, cursor), token, fetchImpl);
    } catch (error) {
      if (error instanceof CliError && pageIndex > 0) {
        throw new CliError(`${pageIndex + 1}ページ目の取得に失敗しました。${error.message}`);
      }
      throw error;
    }

    pages.push(page);
    if (page.next_cursor === null) {
      return pages;
    }
    if (usedCursors.has(page.next_cursor)) {
      throw new CliError('同じ next_cursor が繰り返し返されました');
    }
    usedCursors.add(page.next_cursor);
    cursor = page.next_cursor;
  }

  throw new CliError(`ページ数が上限（${MAX_PAGES}）を超えました`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(USAGE);
    return;
  }

  const baseUrl = resolveBaseUrl(process.env.QUIZ_AGENT_BASE_URL || SITE_URL);
  const token = await readTokenFile();
  const pages = await fetchAllPages({ baseUrl, category: options.category, token });
  const result = mergePages(pages, new Date().toISOString());
  const output = `${JSON.stringify(result, null, 2)}\n`;

  if (options.out) {
    await writeFile(options.out, output, 'utf8');
    console.error(`${options.out} に ${result.count} 問を書き出しました`);
  } else {
    process.stdout.write(output);
  }
}

const isDirectRun =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main().catch((error) => {
    if (error instanceof CliError) {
      console.error(error.message);
      if (error.showUsage) {
        console.error(USAGE);
      }
    } else {
      console.error('予期しないエラーで終了しました:', error?.message ?? error);
    }
    process.exitCode = 1;
  });
}
