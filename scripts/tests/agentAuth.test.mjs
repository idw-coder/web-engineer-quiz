// 実行: pnpm test（node --test scripts/tests/*.test.mjs）
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  extractBearerToken,
  parseAgentTokenHash,
  verifyAgentAuthorization,
} from '../../src/lib/server/agentAuth.ts';

const token = `qz_${'ab'.repeat(32)}`;
const hash = createHash('sha256').update(token).digest('hex');

test('正しいトークンなら通す', () => {
  assert.deepEqual(verifyAgentAuthorization(`Bearer ${token}`, hash), { ok: true });
});

test('違うトークンは401', () => {
  assert.deepEqual(verifyAgentAuthorization(`Bearer qz_${'cd'.repeat(32)}`, hash), {
    ok: false,
    status: 401,
  });
});

test('qz_ 接頭辞を除いた値は別のトークンとして扱う', () => {
  assert.equal(verifyAgentAuthorization(`Bearer ${token.slice(3)}`, hash).ok, false);
});

test('ヘッダーなしは401', () => {
  assert.deepEqual(verifyAgentAuthorization(null, hash), { ok: false, status: 401 });
  assert.deepEqual(verifyAgentAuthorization(undefined, hash), { ok: false, status: 401 });
  assert.deepEqual(verifyAgentAuthorization('', hash), { ok: false, status: 401 });
});

test('Bearer 以外の方式は401', () => {
  const basic = `Basic ${Buffer.from(`quiz:${token}`).toString('base64')}`;
  assert.deepEqual(verifyAgentAuthorization(basic, hash), { ok: false, status: 401 });
  assert.deepEqual(verifyAgentAuthorization(token, hash), { ok: false, status: 401 });
  assert.deepEqual(verifyAgentAuthorization('Bearer', hash), { ok: false, status: 401 });
  assert.deepEqual(verifyAgentAuthorization(`Bearer ${token} extra`, hash), {
    ok: false,
    status: 401,
  });
});

test('環境変数が未設定なら404（APIを無効にする）', () => {
  assert.deepEqual(verifyAgentAuthorization(`Bearer ${token}`, undefined), {
    ok: false,
    status: 404,
  });
  assert.deepEqual(verifyAgentAuthorization(`Bearer ${token}`, ''), { ok: false, status: 404 });
});

test('環境変数の形式が不正なら、正しいトークンでも404', () => {
  for (const value of [
    hash.toUpperCase(),
    hash.slice(0, 63),
    `${hash}0`,
    ` ${hash}`,
    `${hash}\n`,
    'z'.repeat(64),
    token,
  ]) {
    assert.deepEqual(verifyAgentAuthorization(`Bearer ${token}`, value), {
      ok: false,
      status: 404,
    });
  }
});

test('環境変数が不正なときは、ヘッダーがなくても401ではなく404', () => {
  assert.deepEqual(verifyAgentAuthorization(null, 'invalid'), { ok: false, status: 404 });
});

test('parseAgentTokenHash は正しい値を32バイトにする', () => {
  assert.equal(parseAgentTokenHash(hash)?.length, 32);
  assert.equal(parseAgentTokenHash('invalid'), null);
});

test('extractBearerToken は方式名の大文字小文字を区別しない', () => {
  assert.equal(extractBearerToken(`bearer ${token}`), token);
  assert.equal(extractBearerToken(`Bearer\t${token}`), null);
});
