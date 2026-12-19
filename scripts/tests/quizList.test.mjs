// 実行: pnpm test（node --test scripts/tests/*.test.mjs）
// 本番APIには接続しない。fetch は差し替える
// リポジトリ直下の .env.agent は読まない。ファイルを使うテストは一時ディレクトリで行う
import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  CliError,
  DEFAULT_ENV_FILE,
  buildPageUrl,
  fetchAllPages,
  isPrivateFileMode,
  mergePages,
  parseArgs,
  parseTokenFile,
  readTokenFile,
  resolveBaseUrl,
  resolveEnvFilePath,
} from '../quiz-list.mjs';

const token = `qz_${'ab'.repeat(32)}`;

test('引数: --category と --out を読む', () => {
  assert.deepEqual(parseArgs(['--category', 'aws', '--out', 'out.json']), {
    category: 'aws',
    out: 'out.json',
    help: false,
  });
  assert.deepEqual(parseArgs(['--category=aws']), { category: 'aws', out: null, help: false });
});

test('引数: pnpm が渡す先頭の -- は無視する', () => {
  assert.equal(parseArgs(['--', '--category', 'aws']).category, 'aws');
});

test('引数: --category がなければエラー', () => {
  assert.throws(() => parseArgs([]), CliError);
  assert.throws(() => parseArgs(['--out', 'out.json']), CliError);
});

test('引数: 値がない・不明な引数・重複はエラー', () => {
  assert.throws(() => parseArgs(['--category']), CliError);
  assert.throws(() => parseArgs(['--category', '--out', 'x.json']), CliError);
  assert.throws(() => parseArgs(['--category=']), CliError);
  assert.throws(() => parseArgs(['--category', 'aws', '--limit', '10']), CliError);
  assert.throws(() => parseArgs(['aws']), CliError);
  assert.throws(() => parseArgs(['--category', 'aws', '--category', 'docker']), CliError);
});

test('引数: --help だけなら --category がなくてもよい', () => {
  assert.equal(parseArgs(['--help']).help, true);
});

test('URL: https は許可し、オリジンにする', () => {
  assert.equal(resolveBaseUrl('https://study.ntorelabo.com'), 'https://study.ntorelabo.com');
  assert.equal(resolveBaseUrl('https://study.ntorelabo.com/'), 'https://study.ntorelabo.com');
});

test('URL: http は localhost だけ許可する', () => {
  assert.equal(resolveBaseUrl('http://localhost:3000'), 'http://localhost:3000');
  for (const url of [
    'http://study.ntorelabo.com',
    'http://127.0.0.1:3000',
    'http://localhost.example.com',
    'ftp://localhost',
  ]) {
    assert.throws(() => resolveBaseUrl(url), CliError, url);
  }
});

test('URL: 解析できない値、認証情報やパスを含む値はエラー', () => {
  for (const url of ['', 'study.ntorelabo.com', 'https://user:pass@example.com', 'https://example.com/api', 'https://example.com/?a=1']) {
    assert.throws(() => resolveBaseUrl(url), CliError, url);
  }
});

test('ページのURLに category・limit・cursor を付ける', () => {
  const url = new URL(buildPageUrl('https://example.com', 'aws', 'abc'));
  assert.equal(url.pathname, '/api/agent/quizzes');
  assert.equal(url.searchParams.get('category'), 'aws');
  assert.equal(url.searchParams.get('limit'), '100');
  assert.equal(url.searchParams.get('cursor'), 'abc');
  assert.equal(new URL(buildPageUrl('https://example.com', 'aws', null)).searchParams.has('cursor'), false);
});

const category = { id: 3, slug: 'aws', name: 'AWS' };
const page = (ids, nextCursor) => ({
  category,
  quizzes: ids.map((id) => ({ id })),
  next_cursor: nextCursor,
});

test('ページ結合: 順番を保って1つにまとめる', () => {
  const merged = mergePages([page([1, 2], 'x'), page([3], null)], '2026-12-13T00:00:00.000Z');
  assert.deepEqual(merged, {
    category,
    fetched_at: '2026-12-13T00:00:00.000Z',
    count: 3,
    quizzes: [{ id: 1 }, { id: 2 }, { id: 3 }],
  });
});

test('ページ結合: 重複やカテゴリーの食い違いはエラー', () => {
  assert.throws(() => mergePages([page([1, 2], 'x'), page([2], null)], ''), CliError);
  assert.throws(
    () => mergePages([page([1], 'x'), { ...page([2], null), category: { ...category, id: 4 } }], ''),
    CliError,
  );
  assert.throws(() => mergePages([], ''), CliError);
});

const jsonResponse = (body, status = 200, headers = {}) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });

test('取得: next_cursor が null になるまで続け、トークンを Bearer で送る', async () => {
  const calls = [];
  const responses = [page([1, 2], 'c1'), page([3], null)];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse(responses[calls.length - 1]);
  };

  const pages = await fetchAllPages({ baseUrl: 'https://example.com', category: 'aws', token, fetchImpl });
  assert.equal(pages.length, 2);
  assert.equal(new URL(calls[1].url).searchParams.get('cursor'), 'c1');
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${token}`);
});

test('取得: 途中のページが失敗したらエラーにし、トークンをメッセージに含めない', async () => {
  let count = 0;
  const fetchImpl = async () => {
    count++;
    return count === 1 ? jsonResponse(page([1], 'c1')) : jsonResponse({ error: 'Internal server error' }, 500);
  };

  await assert.rejects(
    fetchAllPages({ baseUrl: 'https://example.com', category: 'aws', token, fetchImpl }),
    (error) => error instanceof CliError && error.message.includes('500') && !error.message.includes(token),
  );
});

test('取得: 通信エラー・JSON不正・形の不正はエラー', async () => {
  const cases = [
    async () => {
      throw new TypeError('fetch failed', { cause: new Error('ECONNREFUSED') });
    },
    async () => jsonResponse('<html>'),
    async () => jsonResponse({ quizzes: [] }),
    async () => jsonResponse({ category, quizzes: [], next_cursor: '' }),
  ];
  for (const fetchImpl of cases) {
    await assert.rejects(
      fetchAllPages({ baseUrl: 'https://example.com', category: 'aws', token, fetchImpl }),
      CliError,
    );
  }
});

test('取得: 429 は Retry-After を添えてエラーにする', async () => {
  const fetchImpl = async () => jsonResponse({ error: 'Too many requests' }, 429, { 'Retry-After': '30' });
  await assert.rejects(
    fetchAllPages({ baseUrl: 'https://example.com', category: 'aws', token, fetchImpl }),
    (error) => error instanceof CliError && error.message.includes('429') && error.message.includes('30'),
  );
});

test('取得: 同じ next_cursor が繰り返されたら止める', async () => {
  const fetchImpl = async () => jsonResponse(page([], 'same'));
  await assert.rejects(
    fetchAllPages({ baseUrl: 'https://example.com', category: 'aws', token, fetchImpl }),
    CliError,
  );
});

/** CliError で、メッセージにトークンの値を含まず、pattern に一致することを確かめる */
const rejectsWithoutToken = (pattern) => (error) =>
  error instanceof CliError && pattern.test(error.message) && !error.message.includes(token);

test('ファイルのパス: 既定はリポジトリ直下の .env.agent、QUIZ_AGENT_ENV_FILE があればそれを使う', () => {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  assert.equal(DEFAULT_ENV_FILE, path.join(repoRoot, '.env.agent'));
  assert.equal(resolveEnvFilePath({}), DEFAULT_ENV_FILE);
  assert.equal(resolveEnvFilePath({ QUIZ_AGENT_ENV_FILE: '' }), DEFAULT_ENV_FILE);
  assert.equal(resolveEnvFilePath({ QUIZ_AGENT_ENV_FILE: '/tmp/x.env' }), '/tmp/x.env');
});

test('解析: QUIZ_AGENT_TOKEN の1行を読む', () => {
  assert.equal(parseTokenFile(`QUIZ_AGENT_TOKEN=${token}\n`), token);
  assert.equal(parseTokenFile(`QUIZ_AGENT_TOKEN=${token}`), token);
  assert.equal(parseTokenFile(`QUIZ_AGENT_TOKEN=${token}\r\n`), token);
});

test('解析: コメント・空行・ほかのキーは無視する', () => {
  const text = `# エージェント用APIのトークン\n\n  # インデントしたコメント\nOTHER_KEY=value\nQUIZ_AGENT_TOKEN=${token}\n\n`;
  assert.equal(parseTokenFile(text), token);
  assert.equal(parseTokenFile(`# QUIZ_AGENT_TOKEN=qz_old\nQUIZ_AGENT_TOKEN=${token}\n`), token);
});

test('解析: キーがなければエラー', () => {
  for (const text of ['', '# コメントだけ\n', 'OTHER_KEY=value\n', `${token}\n`]) {
    assert.throws(() => parseTokenFile(text), rejectsWithoutToken(/QUIZ_AGENT_TOKEN がありません/), JSON.stringify(text));
  }
});

test('解析: QUIZ_AGENT_TOKEN が複数あればエラー', () => {
  assert.throws(
    () => parseTokenFile(`QUIZ_AGENT_TOKEN=${token}\nQUIZ_AGENT_TOKEN=${token}\n`),
    rejectsWithoutToken(/複数/),
  );
});

test('解析: 値が qz_ で始まらなければエラー', () => {
  assert.throws(() => parseTokenFile(`QUIZ_AGENT_TOKEN=${'ab'.repeat(32)}\n`), rejectsWithoutToken(/qz_ で始まっていません/));
});

test('解析: 値が空、または空白などを含めばエラー', () => {
  for (const value of ['', ` ${token}`, `${token} `, `${token}\t`, `${token} # コメント`, `qz_あ`]) {
    assert.throws(() => parseTokenFile(`QUIZ_AGENT_TOKEN=${value}\n`), rejectsWithoutToken(/空白・改行/), JSON.stringify(value));
  }
});

test('解析: 引用符・export・= の前後の空白は分かるエラーにする', () => {
  assert.throws(() => parseTokenFile(`QUIZ_AGENT_TOKEN="${token}"\n`), rejectsWithoutToken(/引用符/));
  assert.throws(() => parseTokenFile(`QUIZ_AGENT_TOKEN='${token}'\n`), rejectsWithoutToken(/引用符/));
  assert.throws(() => parseTokenFile(`export QUIZ_AGENT_TOKEN=${token}\n`), rejectsWithoutToken(/export/));
  assert.throws(() => parseTokenFile(`QUIZ_AGENT_TOKEN = ${token}\n`), rejectsWithoutToken(/空白は使えません/));
});

test('権限: 所有者だけなら可、グループやその他に権限があれば不可', () => {
  assert.equal(isPrivateFileMode(0o100600), true);
  assert.equal(isPrivateFileMode(0o400), true);
  assert.equal(isPrivateFileMode(0o100644), false);
  assert.equal(isPrivateFileMode(0o640), false);
  assert.equal(isPrivateFileMode(0o604), false);
});

test('読み込み: 読み取りを差し替えて、権限と内容を確認する', async () => {
  const load = (mode, text) => async () => ({ mode, text });
  assert.equal(await readTokenFile('/x/.env.agent', load(0o100600, `QUIZ_AGENT_TOKEN=${token}\n`)), token);
  await assert.rejects(
    readTokenFile('/x/.env.agent', load(0o100644, `QUIZ_AGENT_TOKEN=${token}\n`)),
    rejectsWithoutToken(/chmod 600 '\/x\/\.env\.agent'/),
  );
  await assert.rejects(
    readTokenFile('/x/.env.agent', load(0o100600, `QUIZ_AGENT_TOKEN=${token} \n`)),
    rejectsWithoutToken(/\/x\/\.env\.agent: 1行目/),
  );
});

test('読み込み: 読めないときは作成手順を案内する', async () => {
  const fail = async () => {
    throw Object.assign(new Error('no such file'), { code: 'ENOENT' });
  };
  await assert.rejects(readTokenFile('/x/.env.agent', fail), rejectsWithoutToken(/ENOENT[\s\S]*umask 077/));
});

test('読み込み: 一時ディレクトリの実ファイルで権限を確かめる', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'quiz-list-test-'));
  try {
    const file = path.join(dir, '.env.agent');
    await writeFile(file, `QUIZ_AGENT_TOKEN=${token}\n`, { mode: 0o600 });
    await chmod(file, 0o600);
    assert.equal(await readTokenFile(file), token);

    await chmod(file, 0o644);
    await assert.rejects(readTokenFile(file), rejectsWithoutToken(/chmod 600/));

    await assert.rejects(readTokenFile(path.join(dir, 'missing')), rejectsWithoutToken(/ENOENT/));
    await assert.rejects(readTokenFile(dir), rejectsWithoutToken(/ENOTFILE/));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
