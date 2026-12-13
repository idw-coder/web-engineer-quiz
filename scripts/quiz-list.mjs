// 本番のクイズ一覧を、AIエージェント用API（GET /api/agent/quizzes）から全件取得する。
//
// 使い方: pnpm quiz:list --category <slug> [--out <file>]
//
// トークンは macOS のキーチェーンから読む。保存手順は docs/technical/agent-quiz-api.md。
// トークンは標準出力にも標準エラーにも出さない。
import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_URL } from '../src/lib/site.ts';

export const KEYCHAIN_SERVICE = 'web-engineer-quiz-agent';
export const KEYCHAIN_ACCOUNT = 'quiz';
export const PAGE_LIMIT = 100;
const MAX_PAGES = 1000;

const USAGE = 'Usage: pnpm quiz:list --category <slug> [--out <file>]';

const KEYCHAIN_HELP = `キーチェーンからトークンを読めませんでした。
次のコマンドを実行し、表示されたプロンプトにトークンを貼り付けて保存してください（値はコマンド引数に書かない）。

  security add-generic-password -s ${KEYCHAIN_SERVICE} -a ${KEYCHAIN_ACCOUNT} -w

詳しい手順: docs/technical/agent-quiz-api.md の「トークンの発行と設定」`;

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

function execFileAsync(file, args) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { encoding: 'utf8' }, (error, stdout) => {
      if (error) reject(error);
      else resolve(stdout);
    });
  });
}

/** キーチェーンからトークンを読む。シェルを経由せず security を直接実行する */
export async function readTokenFromKeychain(run = execFileAsync) {
  let stdout;
  try {
    stdout = await run('security', [
      'find-generic-password',
      '-s',
      KEYCHAIN_SERVICE,
      '-a',
      KEYCHAIN_ACCOUNT,
      '-w',
    ]);
  } catch {
    throw new CliError(KEYCHAIN_HELP);
  }

  const token = String(stdout).replace(/\n$/, '');
  if (!/^[\x21-\x7e]+$/.test(token)) {
    throw new CliError(`キーチェーンのトークンが空か、空白・改行などを含んでいます。\n\n${KEYCHAIN_HELP}`);
  }
  return token;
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
  const token = await readTokenFromKeychain();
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
