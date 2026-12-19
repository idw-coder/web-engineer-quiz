// 実行: pnpm test（node --test scripts/tests/*.test.mjs）
// 本番APIには接続しない。fetch は差し替える
// リポジトリ直下の .env.agent と .agent/ は使わない。ファイルを使うテストは一時ディレクトリで行う
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { CliError, parseFileArgs } from '../lib/quiz-agent.mjs';
import { formatValidationErrors, stripSources, validateQuizFile, validateSources } from '../lib/quiz-file.mjs';
import {
  HISTORY_FILE,
  MAX_ATTEMPTS,
  appendHistory,
  buildHistoryEntry,
  classifyResponse,
  sendOnce,
  sha256Hex,
  submitWithRetry,
  summarizeResult,
} from '../quiz-add.mjs';

const token = `qz_${'ab'.repeat(32)}`;
const url = 'https://example.com/api/agent/quizzes';

const fileQuiz = (overrides = {}) => ({
  slug: 'aws-asg-target-tracking',
  question: '問題文',
  choices: [
    { text: '選択肢A', is_correct: false },
    { text: '選択肢B', is_correct: true },
  ],
  explanation: '解説',
  tags: ['ec2'],
  sources: [{ url: 'https://docs.aws.amazon.com/autoscaling/', checked_at: '2026-12-19' }],
  ...overrides,
});

const fileBody = (quizzes = [fileQuiz()], overrides = {}) => ({ category: 'aws-basic', quizzes, ...overrides });

const without = (object, key) => Object.fromEntries(Object.entries(object).filter(([k]) => k !== key));

test('引数: ファイルを1つだけ受け取る', () => {
  assert.deepEqual(parseFileArgs(['a.json']), { file: 'a.json', help: false });
  assert.deepEqual(parseFileArgs(['--', 'a.json']), { file: 'a.json', help: false });
  assert.equal(parseFileArgs(['--help']).help, true);
  assert.throws(() => parseFileArgs([]), CliError);
  assert.throws(() => parseFileArgs(['a.json', 'b.json']), CliError);
  assert.throws(() => parseFileArgs(['--category', 'a.json']), CliError);
});

test('sources: 1つ以上の https URL と YYYY-MM-DD の確認日が必要', () => {
  assert.deepEqual(validateSources([{ url: 'https://docs.aws.amazon.com/', checked_at: '2026-02-28' }]), []);
  assert.deepEqual(validateSources(undefined).map((e) => e.field), ['sources']);
  assert.deepEqual(validateSources([]).map((e) => e.field), ['sources']);
  assert.deepEqual(validateSources('https://x').map((e) => e.field), ['sources']);
  assert.deepEqual(validateSources(['https://x']).map((e) => e.field), ['sources[0]']);
  assert.deepEqual(
    validateSources([{ url: 'http://docs.aws.amazon.com/', checked_at: '2026-12-19' }]).map((e) => e.field),
    ['sources[0].url'],
  );
  assert.deepEqual(validateSources([{ url: 'not a url', checked_at: '2026-12-19' }]).map((e) => e.field), ['sources[0].url']);
  for (const checked_at of ['2026-2-1', '2026/12/19', '2026-02-30', '2026-13-01', '', 20261219]) {
    assert.deepEqual(
      validateSources([{ url: 'https://x.example/', checked_at }]).map((e) => e.field),
      ['sources[0].checked_at'],
      String(checked_at),
    );
  }
  assert.deepEqual(
    validateSources([{ url: 'https://x.example/', checked_at: '2026-12-19', title: 'x' }]).map((e) => e.field),
    ['sources[0].title'],
  );
});

test('ファイル検証: 正しければ sources を取り除いた送信用の本文を返す', () => {
  const { errors, body } = validateQuizFile(fileBody());
  assert.deepEqual(errors, []);
  assert.deepEqual(body, { category: 'aws-basic', quizzes: [without(fileQuiz(), 'sources')] });
  assert.equal(JSON.stringify(body).includes('sources'), false);
});

test('ファイル検証: sources がない問題はエラーにし、本文は返さない', () => {
  const second = { ...without(fileQuiz(), 'sources'), slug: 'aws-b', question: '別' };
  const { errors, body } = validateQuizFile(fileBody([fileQuiz(), second]));
  assert.equal(body, null);
  assert.deepEqual(errors, [
    { quiz_index: 1, slug: 'aws-b', field: 'sources', message: 'is required (出典の公式ドキュメントURLと確認日)' },
  ]);
});

test('ファイル検証: サーバーと同じ検証と、許可カテゴリーを確かめる', () => {
  const { errors } = validateQuizFile(
    fileBody([fileQuiz({ choices: [{ text: 'A', is_correct: 'false' }, { text: 'B', is_correct: true }] })], {
      category: 'docker',
    }),
  );
  assert.deepEqual(
    errors.map((e) => [e.quiz_index, e.field]),
    [
      [null, 'category'],
      [0, 'choices[0].is_correct'],
    ],
  );
});

test('ファイル検証: エラーは何問目の順に並び、問題ごとにまとめて表示する', () => {
  const { errors } = validateQuizFile(
    fileBody([fileQuiz({ sources: [] }), fileQuiz({ slug: 'aws-b', question: ' ', sources: undefined })], { extra: 1 }),
  );
  assert.deepEqual(
    errors.map((e) => [e.quiz_index, e.field]),
    [
      [null, 'extra'],
      [0, 'sources'],
      [1, 'sources'],
      [1, 'question'],
    ],
  );
  const text = formatValidationErrors(errors);
  assert.match(text, /4 件/);
  assert.match(text, /リクエスト全体:\n  - extra: unknown property/);
  assert.match(text, /quizzes\[1\] \(aws-b\):\n  - sources: .*\n  - question: /);
});

test('ファイル検証: 送信時の本文が 512KB を超えたらエラー', () => {
  const long = 'あ'.repeat(9000); // 27000バイト
  const quizzes = Array.from({ length: 20 }, (_, i) =>
    fileQuiz({ slug: `aws-q-${i}`, question: `問題${i}`, explanation: long }),
  );
  const { errors } = validateQuizFile(fileBody(quizzes));
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /max 524288/);
});

test('stripSources: 想定外の形はそのまま残す', () => {
  assert.equal(stripSources(null), null);
  assert.deepEqual(stripSources({ quizzes: 'x' }), { quizzes: 'x' });
  assert.deepEqual(stripSources({ quizzes: ['x', { a: 1, sources: [] }] }), { quizzes: ['x', { a: 1 }] });
});

const created = { status: 'created', quizzes: [{ slug: 'aws-a', id: 11 }] };
const already = { status: 'already_created', quizzes: [{ slug: 'aws-a', id: 11 }] };
const dailyLimitBody = { error: 'daily_limit_exceeded', limit: 100, used: 95, requested: 10 };

test('判定: 201 created・200 already_created は成功、本文の形が違えば結果不明', () => {
  assert.equal(classifyResponse(201, created), 'success');
  assert.equal(classifyResponse(200, already), 'success');
  assert.equal(classifyResponse(201, already), 'unknown');
  assert.equal(classifyResponse(200, created), 'unknown');
  assert.equal(classifyResponse(201, null), 'unknown');
  assert.equal(classifyResponse(201, { status: 'created', quizzes: [{ slug: 'a' }] }), 'unknown');
});

test('判定: 409 は衝突、それ以外の 4xx は送信側の誤り、5xx などは結果不明', () => {
  assert.equal(classifyResponse(409, { error: 'slug_conflict' }), 'conflict');
  for (const status of [400, 401, 403, 404, 413, 429]) {
    assert.equal(classifyResponse(status, null), 'client_error', String(status));
  }
  for (const status of [500, 502, 503, 504, 204, 302]) {
    assert.equal(classifyResponse(status, null), 'unknown', String(status));
  }
});

test('判定: 429 は本文が daily_limit_exceeded なら1日の上限、それ以外は回数制限として送信側の誤り', () => {
  assert.equal(classifyResponse(429, dailyLimitBody), 'daily_limit');
  assert.equal(classifyResponse(429, { error: 'Too many requests' }), 'client_error');
  assert.equal(classifyResponse(429, null), 'client_error');
  assert.equal(classifyResponse(400, dailyLimitBody), 'client_error');
});

const jsonResponse = (body, status) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

test('送信: POST で本文とトークンを送り、タイムアウトの signal を付ける', async () => {
  let call;
  const fetchImpl = async (u, init) => {
    call = { u, init };
    return jsonResponse(created, 201);
  };
  const attempt = await sendOnce({ url, token, bodyText: '{"x":1}', fetchImpl });
  assert.equal(call.u, url);
  assert.equal(call.init.method, 'POST');
  assert.equal(call.init.body, '{"x":1}');
  assert.equal(call.init.headers.Authorization, `Bearer ${token}`);
  assert.equal(call.init.redirect, 'error');
  assert.ok(call.init.signal instanceof AbortSignal);
  assert.deepEqual(attempt, { status: 201, error: null, body: created, text: JSON.stringify(created), outcome: 'success' });
});

test('送信: 通信エラーは network、時間切れは timeout として結果不明にする', async () => {
  const network = await sendOnce({
    url,
    token,
    bodyText: '{}',
    fetchImpl: async () => {
      throw new TypeError('fetch failed', { cause: new Error('ECONNRESET') });
    },
  });
  assert.deepEqual(network, { status: null, error: 'network', body: null, text: null, outcome: 'unknown' });

  const hang = (_u, init) =>
    new Promise((_, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason));
    });
  const timeout = await sendOnce({ url, token, bodyText: '{}', fetchImpl: hang, timeoutMs: 10 });
  assert.deepEqual(timeout, { status: null, error: 'timeout', body: null, text: null, outcome: 'unknown' });
});

test('送信: 本文がJSONでなければ body は null（5xx の HTML など）', async () => {
  const attempt = await sendOnce({ url, token, bodyText: '{}', fetchImpl: async () => jsonResponse('<html>', 502) });
  assert.deepEqual(attempt, { status: 502, error: null, body: null, text: '<html>', outcome: 'unknown' });
});

/** 応答を順に返す send と、記録を集める record を作る */
const scripted = (attempts) => {
  const sent = [];
  const recorded = [];
  let sleeps = 0;
  return {
    sent,
    recorded,
    get sleeps() {
      return sleeps;
    },
    options: {
      send: async () => {
        const next = attempts[sent.length];
        sent.push(next);
        return next;
      },
      record: async (attempt, attemptNumber) => {
        recorded.push({ attempt, attemptNumber });
      },
      sleep: async () => {
        sleeps++;
      },
    },
  };
};

const ok201 = { status: 201, error: null, body: created, text: '', outcome: 'success' };
const ok200 = { status: 200, error: null, body: already, text: '', outcome: 'success' };
const conflict409 = {
  status: 409,
  error: null,
  body: { error: 'slug_conflict', conflicts: [{ slug: 'aws-a', state: 'different', id: 5 }] },
  text: '',
  outcome: 'conflict',
};
const bad400 = { status: 400, error: null, body: { error: 'validation_failed', errors: [] }, text: '', outcome: 'client_error' };
const daily429 = { status: 429, error: null, body: dailyLimitBody, text: '', outcome: 'daily_limit' };
const rate429 = { status: 429, error: null, body: { error: 'Too many requests' }, text: '', outcome: 'client_error' };
const err503 = { status: 503, error: null, body: { error: 'lock_timeout' }, text: '', outcome: 'unknown' };
const err500 = { status: 500, error: null, body: null, text: 'oops', outcome: 'unknown' };
const networkError = { status: null, error: 'network', body: null, text: null, outcome: 'unknown' };
const timeoutError = { status: null, error: 'timeout', body: null, text: null, outcome: 'unknown' };

async function run(attempts) {
  const s = scripted(attempts);
  const result = await submitWithRetry(s.options);
  return { s, result, summary: summarizeResult(result, { category: 'aws-basic' }) };
}

test('再送: 201・200 は1回で成功、終了コード0', async () => {
  for (const attempt of [ok201, ok200]) {
    const { s, summary } = await run([attempt]);
    assert.equal(s.sent.length, 1);
    assert.equal(s.sleeps, 0);
    assert.equal(summary.exitCode, 0);
    assert.match(summary.stdout.join('\n'), /aws-a {2}id=11/);
  }
});

test('再送: 409 は送り直さず、内容を表示して終了コード1', async () => {
  const { s, summary } = await run([conflict409]);
  assert.equal(s.sent.length, 1);
  assert.equal(summary.exitCode, 1);
  assert.match(summary.stderr.join('\n'), /slug を変えて送り直さず/);
  assert.match(summary.stderr.join('\n'), /"state": "different"/);
});

test('再送: 409 以外の 4xx も送り直さず、終了コード1', async () => {
  const { s, summary } = await run([bad400]);
  assert.equal(s.sent.length, 1);
  assert.equal(summary.exitCode, 1);
  assert.match(summary.stderr.join('\n'), /HTTP 400/);
});

test('再送: 1日の上限の 429 は送り直さず、上限・使用数・今回の件数を表示して終了コード1', async () => {
  const { s, summary } = await run([daily429]);
  assert.equal(s.sent.length, 1);
  assert.equal(s.sleeps, 0);
  assert.equal(summary.exitCode, 1);
  const text = summary.stderr.join('\n');
  assert.match(text, /daily_limit_exceeded/);
  assert.match(text, /上限: 100問/);
  assert.match(text, /使用数: 95問/);
  assert.match(text, /今回の件数: 10問/);
  assert.doesNotMatch(text, /Too many requests/);
});

test('再送: 回数制限の 429 は送り直さず、1日の上限とは別の表示で終了コード1', async () => {
  const { s, summary } = await run([rate429]);
  assert.equal(s.sent.length, 1);
  assert.equal(summary.exitCode, 1);
  const text = summary.stderr.join('\n');
  assert.match(text, /HTTP 429 Too many requests/);
  assert.match(text, /1日の上限ではありません/);
});

test('再送: 5xx・通信エラー・タイムアウトの後は1回だけ送り直し、その結果で判定する', async () => {
  for (const first of [err500, err503, networkError, timeoutError]) {
    for (const [second, exitCode] of [
      [ok200, 0],
      [ok201, 0],
      [conflict409, 1],
      [bad400, 1],
      [daily429, 1],
    ]) {
      const { s, summary } = await run([first, second]);
      assert.equal(s.sent.length, 2);
      assert.equal(s.sleeps, 1);
      assert.equal(summary.exitCode, exitCode, `${JSON.stringify(first)} → ${JSON.stringify(second)}`);
    }
  }
});

test('再送: 2回目も結果不明なら、それ以上送らず quiz:list での確認を促して終了コード1', async () => {
  const { s, summary } = await run([timeoutError, err503]);
  assert.equal(s.sent.length, MAX_ATTEMPTS);
  assert.equal(summary.exitCode, 1);
  const text = summary.stderr.join('\n');
  assert.match(text, /1回目: タイムアウト（70秒）、2回目: HTTP 503/);
  assert.match(text, /pnpm quiz:list --category aws-basic/);
});

test('再送: 送信のたびに記録する（再送も含む）', async () => {
  const { s } = await run([networkError, ok200]);
  assert.deepEqual(
    s.recorded.map((r) => [r.attemptNumber, r.attempt.status, r.attempt.error]),
    [
      [1, null, 'network'],
      [2, 200, null],
    ],
  );
});

const historyArgs = (attempt) => ({
  at: '2026-12-19T00:00:00.000Z',
  file: '/tmp/quizzes.json',
  baseUrl: 'https://example.com',
  attemptNumber: 1,
  category: 'aws-basic',
  slugs: ['aws-a'],
  bodySha256: sha256Hex('{}'),
  attempt,
});

test('履歴: 1行の形。成功なら返ってきたIDを入れる', () => {
  assert.deepEqual(buildHistoryEntry(historyArgs(ok201)), {
    at: '2026-12-19T00:00:00.000Z',
    file: '/tmp/quizzes.json',
    base_url: 'https://example.com',
    attempt: 1,
    category: 'aws-basic',
    slugs: ['aws-a'],
    body_sha256: '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a',
    status: 201,
    error: null,
    quiz_ids: [11],
  });
});

test('履歴: ステータスがなければエラー種別を入れ、409 の既存IDは quiz_ids に入れない', () => {
  const timeout = buildHistoryEntry(historyArgs(timeoutError));
  assert.equal(timeout.status, null);
  assert.equal(timeout.error, 'timeout');
  assert.deepEqual(timeout.quiz_ids, []);
  assert.deepEqual(buildHistoryEntry(historyArgs(conflict409)).quiz_ids, []);
});

test('履歴: 既定の置き場所はリポジトリ直下の .agent/quiz-add-history.jsonl', () => {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  assert.equal(HISTORY_FILE, path.join(repoRoot, '.agent', 'quiz-add-history.jsonl'));
});

test('履歴: ディレクトリを作り、1行ずつ追記する', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'quiz-add-test-'));
  try {
    const file = path.join(dir, 'nested', 'history.jsonl');
    await appendHistory({ n: 1 }, file);
    await appendHistory({ n: 2 }, file);
    assert.equal(await readFile(file, 'utf8'), '{"n":1}\n{"n":2}\n');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('トークンを表示に含めない', async () => {
  for (const attempts of [[ok201], [conflict409], [bad400], [daily429], [rate429], [timeoutError, err500]]) {
    const { summary } = await run(attempts);
    assert.equal([...summary.stdout, ...summary.stderr].join('\n').includes(token), false);
  }
});
