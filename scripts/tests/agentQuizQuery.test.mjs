// 実行: pnpm test（node --test scripts/tests/*.test.mjs）
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  decodeAgentQuizCursor,
  encodeAgentQuizCursor,
  parseAgentQuizListQuery,
} from '../../src/lib/server/agentQuizQuery.ts';

const parse = (query) => parseAgentQuizListQuery(new URLSearchParams(query));

test('category だけなら limit は50、cursor はなし', () => {
  assert.deepEqual(parse('category=aws'), {
    ok: true,
    value: { categorySlug: 'aws', limit: 50, cursor: null },
  });
});

test('category がない・空なら400', () => {
  assert.equal(parse('').ok, false);
  assert.equal(parse('category=').ok, false);
  assert.equal(parse('limit=10').ok, false);
});

test('同じパラメーターを2回指定したら400', () => {
  assert.equal(parse('category=aws&category=docker').ok, false);
  assert.equal(parse('category=aws&limit=1&limit=2').ok, false);
});

test('limit は1と100を受け付ける', () => {
  assert.equal(parse('category=aws&limit=1').value?.limit, 1);
  assert.equal(parse('category=aws&limit=100').value?.limit, 100);
});

test('limit の範囲外は丸めずに400', () => {
  for (const limit of ['0', '101', '-1', '1000000000000000000000']) {
    assert.equal(parse(`category=aws&limit=${limit}`).ok, false, limit);
  }
});

test('limit が整数の文字列でなければ400', () => {
  for (const limit of ['', 'abc', '1.5', '10.0', '1e1', '+5', ' 5', '05', '0x10', '５']) {
    assert.equal(parse(`category=aws&limit=${encodeURIComponent(limit)}`).ok, false, limit);
  }
});

test('自分が発行したカーソルは元に戻る', () => {
  const cursor = encodeAgentQuizCursor({ categoryId: 3, afterId: 120 });
  assert.deepEqual(decodeAgentQuizCursor(cursor), { categoryId: 3, afterId: 120 });
  assert.deepEqual(parse(`category=aws&cursor=${cursor}`).value?.cursor, {
    categoryId: 3,
    afterId: 120,
  });
});

test('不正なカーソルは400', () => {
  const b64 = (value) => Buffer.from(value).toString('base64url');
  const valid = encodeAgentQuizCursor({ categoryId: 3, afterId: 120 });

  for (const cursor of [
    '',
    'not-base64!',
    b64('not json'),
    b64('[]'),
    b64('null'),
    b64('{"c":3}'),
    b64('{"c":3,"a":0}'),
    b64('{"c":3,"a":-1}'),
    b64('{"c":3,"a":1.5}'),
    b64('{"c":3,"a":"120"}'),
    b64('{"c":3,"a":120,"x":1}'),
    b64('{"a":120,"c":3}'),
    b64('{"c":3,"a":9007199254740993}'),
    `${valid}=`,
    `${valid}A`,
  ]) {
    assert.equal(parse(`category=aws&cursor=${encodeURIComponent(cursor)}`).ok, false, cursor);
  }
});
