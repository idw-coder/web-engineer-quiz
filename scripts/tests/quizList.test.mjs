// 実行: pnpm test（node --test scripts/tests/*.test.mjs）
// キーチェーンと本番APIには接続しない。security の実行と fetch は差し替える
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CliError,
  buildPageUrl,
  fetchAllPages,
  mergePages,
  parseArgs,
  readTokenFromKeychain,
  resolveBaseUrl,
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

test('キーチェーン: security を引数配列で呼び、末尾の改行を除く', async () => {
  let called;
  const run = async (file, args) => {
    called = { file, args };
    return `${token}\n`;
  };
  assert.equal(await readTokenFromKeychain(run), token);
  assert.equal(called.file, 'security');
  assert.deepEqual(called.args, ['find-generic-password', '-s', 'web-engineer-quiz-agent', '-a', 'quiz', '-w']);
});

test('キーチェーン: 読めない・空のときは保存手順を案内する', async () => {
  const fail = async () => {
    throw new Error('The specified item could not be found in the keychain.');
  };
  await assert.rejects(readTokenFromKeychain(fail), /security add-generic-password/);
  await assert.rejects(readTokenFromKeychain(async () => '\n'), /security add-generic-password/);
  await assert.rejects(readTokenFromKeychain(async () => `${token} \n`), CliError);
});
