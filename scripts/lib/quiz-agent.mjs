// AIエージェント用API（/api/agent/quizzes）を呼ぶコマンドの共通部分。
// quiz-list.mjs・quiz-validate.mjs・quiz-add.mjs から使う。
//
// トークンはリポジトリ直下の .env.agent（環境変数 QUIZ_AGENT_ENV_FILE で変更可）から読む。
// 作成手順は docs/technical/agent-quiz-api.md。
// - .env.agent は .gitignore の .env* で除外済み
// - Next.js が自動で読む名前（.env / .env.local / .env.<mode> / .env.<mode>.local）ではないので、
//   トークンがサーバーの環境変数に入ることはない
// トークンは標準出力にも標準エラーにも出さない。エラーメッセージにも値を含めない。
import { open } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOKEN_KEY = 'QUIZ_AGENT_TOKEN';
export const DEFAULT_ENV_FILE = fileURLToPath(new URL('../../.env.agent', import.meta.url));

const DOCS_HINT = '詳しい手順: docs/technical/agent-quiz-api.md の「トークンの発行と設定」';

export class CliError extends Error {
  constructor(message, { showUsage = false } = {}) {
    super(message);
    this.name = 'CliError';
    this.showUsage = showUsage;
  }
}

export function usageError(message) {
  return new CliError(message, { showUsage: true });
}

export function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function shellQuote(value) {
  return `'${value.replaceAll("'", "'\\''")}'`;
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

/**
 * ファイルを1つ受け取るコマンド（quiz:validate・quiz:add）の引数を解析する。
 * 不正なら CliError を投げる
 */
export function parseFileArgs(argv) {
  const args = argv[0] === '--' ? argv.slice(1) : argv;
  const options = { file: null, help: false };

  for (const arg of args) {
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (arg.startsWith('-')) {
      throw usageError(`不明な引数です: ${arg}`);
    }
    if (options.file !== null) {
      throw usageError('ファイルは1つだけ指定してください');
    }
    options.file = arg;
  }

  if (!options.help && options.file === null) {
    throw usageError('ファイルを指定してください');
  }
  return options;
}

/** このモジュールを読み込んだスクリプトが、node で直接実行されたものなら true */
export function isDirectRun(importMetaUrl) {
  return process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(importMetaUrl);
}

/** main を実行し、CliError ならメッセージ（と必要なら使い方）を出して終了コード1にする */
export function runCli(main, usage) {
  main().catch((error) => {
    if (error instanceof CliError) {
      console.error(error.message);
      if (error.showUsage) {
        console.error(usage);
      }
    } else {
      console.error('予期しないエラーで終了しました:', error?.message ?? error);
    }
    process.exitCode = 1;
  });
}
