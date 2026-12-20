// クイズ追加用のJSONファイルを検証し、AIエージェント用API（POST /api/agent/quizzes）で本番に登録する。
//
// 使い方: pnpm quiz:add <file>
//
// - 検証は quiz:validate と同じ。1つでもエラーがあれば送らない
// - 送信の前に、quiz:check-sources と同じ出典の確認を必ず行う。1件でもエラーがあれば送らない（省略するオプションはない）
// - 結果が分からないとき（通信エラー・タイムアウト・5xx）だけ、同じ本文を1回だけ送り直す。
//   サーバーは同じ slug・同じ内容の問題がすべて登録済みなら 200 で既存のIDを返すので、二重登録にはならない
// - 409 は送り直さない。slug を変えて送り直すと、同じ問題が別の slug で二重に登録される
// - 429 も送り直さない。1日の上限（daily_limit_exceeded）と回数制限（Too many requests）は表示を分ける
// - 送信のたびに .agent/quiz-add-history.jsonl に1行追記する
// トークンの読み方と接続先の決め方は scripts/lib/quiz-agent.mjs（quiz:list と共通）。トークンは表示しない。
import { createHash } from 'node:crypto';
import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_URL } from '../src/lib/site.ts';
import {
  isDirectRun,
  isPlainObject,
  parseFileArgs,
  readTokenFile,
  resolveBaseUrl,
  runCli,
} from './lib/quiz-agent.mjs';
import { checkSourcesOfFile, formatSourceCheck } from './lib/quiz-sources.mjs';

/** サーバーのロック待ち（GET_LOCK 10秒）や InnoDB の行ロック待ち（既定50秒）より長くする */
export const REQUEST_TIMEOUT_MS = 70_000;
export const RETRY_DELAY_MS = 3_000;
export const MAX_ATTEMPTS = 2;
export const HISTORY_FILE = fileURLToPath(new URL('../.agent/quiz-add-history.jsonl', import.meta.url));

const USAGE = 'Usage: pnpm quiz:add <file>';

function isQuizRefList(value) {
  return (
    Array.isArray(value) &&
    value.every((quiz) => isPlainObject(quiz) && typeof quiz.slug === 'string' && typeof quiz.id === 'number')
  );
}

/**
 * 1回の送信結果を5通りに分ける。
 * - success: 201 created / 200 already_created で、本文の形も正しい
 * - conflict: 409（slug の衝突、問題文の重複）。送り直さない
 * - daily_limit: 429 で本文が daily_limit_exceeded（1日の上限）。送り直さない
 * - client_error: それ以外の 4xx（回数制限の 429 を含む）。送り直さない
 * - unknown: 5xx、それ以外のステータス、2xx でも本文が読めない。登録されたか分からない
 */
export function classifyResponse(status, body) {
  if (status === 201 || status === 200) {
    const expected = status === 201 ? 'created' : 'already_created';
    return isPlainObject(body) && body.status === expected && isQuizRefList(body.quizzes) ? 'success' : 'unknown';
  }
  if (status === 409) return 'conflict';
  if (status === 429 && isPlainObject(body) && body.error === 'daily_limit_exceeded') return 'daily_limit';
  if (status >= 400 && status < 500) return 'client_error';
  return 'unknown';
}

function errorKind(error) {
  return error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'timeout' : 'network';
}

/**
 * 1回送信する。例外は投げず、{ status, error, body, text, outcome } を返す。
 * status はHTTPステータス（届かなければ null）、error は 'timeout' か 'network'（なければ null）
 */
export async function sendOnce({ url, token, bodyText, fetchImpl = fetch, timeoutMs = REQUEST_TIMEOUT_MS }) {
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: bodyText,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    return { status: null, error: errorKind(error), body: null, text: null, outcome: 'unknown' };
  }

  let text;
  try {
    text = await response.text();
  } catch (error) {
    const outcome = classifyResponse(response.status, null);
    return { status: response.status, error: errorKind(error), body: null, text: null, outcome };
  }

  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }

  return { status: response.status, error: null, body, text, outcome: classifyResponse(response.status, body) };
}

/** 送信履歴の1行。quiz_ids は 200・201 の本文の quizzes から取る（409 の本文にある既存のIDは入れない） */
export function buildHistoryEntry({ at, file, baseUrl, attemptNumber, category, slugs, bodySha256, attempt }) {
  const quizIds =
    attempt.outcome === 'success' && isQuizRefList(attempt.body?.quizzes)
      ? attempt.body.quizzes.map((quiz) => quiz.id)
      : [];

  return {
    at,
    file,
    base_url: baseUrl,
    attempt: attemptNumber,
    category,
    slugs,
    body_sha256: bodySha256,
    status: attempt.status,
    error: attempt.error,
    quiz_ids: quizIds,
  };
}

export async function appendHistory(entry, file = HISTORY_FILE) {
  await mkdir(path.dirname(file), { recursive: true });
  await appendFile(file, `${JSON.stringify(entry)}\n`, 'utf8');
}

/**
 * 送信し、結果が分からなければ1回だけ送り直す。
 * send は1回分の送信、record は送信のたびに呼ぶ記録、sleep は待ち時間（テストでは差し替える）
 */
export async function submitWithRetry({ send, record, sleep, onRetry = () => {} }) {
  const attempts = [];

  for (let attemptNumber = 1; attemptNumber <= MAX_ATTEMPTS; attemptNumber++) {
    const attempt = await send();
    attempts.push(attempt);
    await record(attempt, attemptNumber);

    if (attempt.outcome !== 'unknown') break;
    if (attemptNumber < MAX_ATTEMPTS) {
      onRetry(attempt);
      await sleep(RETRY_DELAY_MS);
    }
  }

  return { final: attempts.at(-1), attempts };
}

export function describeAttempt(attempt) {
  if (attempt.status !== null) {
    return attempt.error ? `HTTP ${attempt.status}（本文の受信中に${attempt.error === 'timeout' ? 'タイムアウト' : '通信エラー'}）` : `HTTP ${attempt.status}`;
  }
  return attempt.error === 'timeout' ? `タイムアウト（${REQUEST_TIMEOUT_MS / 1000}秒）` : '通信エラー';
}

function formatBody(attempt) {
  if (attempt.body !== null) return JSON.stringify(attempt.body, null, 2);
  return (attempt.text ?? '').slice(0, 2000);
}

/** 最終結果から、表示する内容と終了コードを決める */
export function summarizeResult({ final, attempts }, { category }) {
  const stdout = [];
  const stderr = [];

  switch (final.outcome) {
    case 'success': {
      const quizzes = final.body.quizzes;
      if (final.status === 201) {
        stdout.push(`登録しました（HTTP 201 created）: ${quizzes.length}問`);
      } else {
        stdout.push(
          `登録済みでした（HTTP 200 already_created）: ${quizzes.length}問。前回の送信で、同じ内容が登録されていました`,
        );
      }
      for (const quiz of quizzes) {
        stdout.push(`  ${quiz.slug}  id=${quiz.id}`);
      }
      return { exitCode: 0, stdout, stderr };
    }

    case 'conflict':
      stderr.push(
        'HTTP 409: 登録しませんでした。slug を変えて送り直さず、次の内容をそのまま報告してください。',
        formatBody(final),
      );
      return { exitCode: 1, stdout, stderr };

    case 'daily_limit': {
      const { limit, used, requested } = final.body;
      stderr.push(
        'HTTP 429 daily_limit_exceeded: 1日の上限を超えるため、登録しませんでした。',
        `  上限: ${limit}問（直近24時間）`,
        `  使用数: ${used}問（直近24時間に登録済み。削除した問題と管理画面で登録した問題も含む）`,
        `  今回の件数: ${requested}問`,
        '送り直したり、問題を分けて送ったりせず、この内容をそのまま報告してください。',
      );
      return { exitCode: 1, stdout, stderr };
    }

    case 'client_error':
      if (final.status === 429) {
        stderr.push(
          'HTTP 429 Too many requests: 短時間のリクエスト回数の上限を超えたため、登録しませんでした（1日の上限ではありません）。',
          formatBody(final),
        );
        return { exitCode: 1, stdout, stderr };
      }
      stderr.push(`HTTP ${final.status}: 登録しませんでした。`, formatBody(final));
      return { exitCode: 1, stdout, stderr };

    default: {
      const history = attempts.map((attempt, i) => `${i + 1}回目: ${describeAttempt(attempt)}`).join('、');
      stderr.push(
        `登録されたかどうか分かりません（${history}）。`,
        `これ以上送らず、本番を pnpm quiz:list --category ${category} で確認してください。`,
      );
      if (final.text) stderr.push(formatBody(final));
      return { exitCode: 1, stdout, stderr };
    }
  }
}

export function sha256Hex(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * ファイルを検証し、出典を確かめてから送信する。終了コードを返す。
 * 出典の確認で1件でもエラーがあれば、トークンを読まず、送信もしない。
 * 引数の関数はテストで差し替える（sourceFetch は出典の取得、apiFetch は本番APIへの送信）
 */
export async function runAdd(
  filePath,
  {
    env = process.env,
    sourceFetch = fetch,
    apiFetch = fetch,
    readToken = () => readTokenFile(),
    historyFile = HISTORY_FILE,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    today,
    out = console.log,
    err = console.error,
  } = {},
) {
  const file = path.resolve(filePath);
  const baseUrl = resolveBaseUrl(env.QUIZ_AGENT_BASE_URL || SITE_URL);
  const { body, result: sourceCheck } = await checkSourcesOfFile(file, { fetchImpl: sourceFetch, today });
  for (const line of formatSourceCheck(sourceCheck)) err(line);
  if (sourceCheck.errorCount > 0) {
    err('出典の確認でエラーがあるため、送信しませんでした。出典を直し、pnpm quiz:check-sources で確かめてから実行してください。');
    return 1;
  }

  const token = await readToken();
  const bodyText = JSON.stringify(body);
  const bodySha256 = sha256Hex(bodyText);
  const slugs = body.quizzes.map((quiz) => quiz.slug);
  const url = new URL('/api/agent/quizzes', baseUrl).toString();
  let historyFailed = false;

  err(`${baseUrl} に ${slugs.length}問を送ります（category=${body.category}）`);

  const result = await submitWithRetry({
    send: () => sendOnce({ url, token, bodyText, fetchImpl: apiFetch }),
    record: async (attempt, attemptNumber) => {
      const entry = buildHistoryEntry({
        at: new Date().toISOString(),
        file,
        baseUrl,
        attemptNumber,
        category: body.category,
        slugs,
        bodySha256,
        attempt,
      });
      try {
        await appendHistory(entry, historyFile);
      } catch (error) {
        historyFailed = true;
        err(`送信履歴を ${historyFile} に書けませんでした（${error?.code ?? error?.message}）。次の1行を手で残してください。`);
        err(JSON.stringify(entry));
      }
    },
    sleep,
    onRetry: (attempt) => {
      err(`1回目の結果が分かりません（${describeAttempt(attempt)}）。同じ内容をもう1回だけ送ります`);
    },
  });

  const summary = summarizeResult(result, { category: body.category });
  for (const line of summary.stdout) out(line);
  for (const line of summary.stderr) err(line);
  return summary.exitCode !== 0 || historyFailed ? 1 : 0;
}

async function main() {
  const options = parseFileArgs(process.argv.slice(2));
  if (options.help) {
    console.log(USAGE);
    return;
  }
  process.exitCode = await runAdd(options.file);
}

if (isDirectRun(import.meta.url)) {
  runCli(main, USAGE);
}
