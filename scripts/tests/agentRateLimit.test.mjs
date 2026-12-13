// 実行: pnpm test（node --test scripts/tests/*.test.mjs）
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRateLimiter } from '../../src/lib/server/agentRateLimit.ts';

const newLimiter = () => createRateLimiter({ limit: 60, windowMs: 60_000 });

test('60回までは通し、61回目は拒否する', () => {
  const limiter = newLimiter();
  for (let i = 0; i < 60; i++) {
    assert.deepEqual(limiter.consume('token', 1_000 + i), { allowed: true }, `${i + 1}回目`);
  }
  assert.equal(limiter.consume('token', 1_060).allowed, false);
});

test('拒否したときは、最初のリクエストから1分経つまでの秒数を Retry-After にする', () => {
  const limiter = newLimiter();
  for (let i = 0; i < 60; i++) limiter.consume('token', 0);
  assert.deepEqual(limiter.consume('token', 15_500), { allowed: false, retryAfterSeconds: 45 });
});

test('1分経てば回復する', () => {
  const limiter = newLimiter();
  for (let i = 0; i < 60; i++) limiter.consume('token', 0);
  assert.equal(limiter.consume('token', 59_999).allowed, false);
  assert.equal(limiter.consume('token', 60_000).allowed, true);
});

test('古いリクエストから順に枠が空く', () => {
  const limiter = newLimiter();
  limiter.consume('token', 0);
  for (let i = 0; i < 59; i++) limiter.consume('token', 30_000);
  assert.equal(limiter.consume('token', 59_000).allowed, false);
  assert.equal(limiter.consume('token', 60_000).allowed, true);
  assert.equal(limiter.consume('token', 60_001).allowed, false);
});

test('拒否されたリクエストは回数に数えない', () => {
  const limiter = newLimiter();
  for (let i = 0; i < 60; i++) limiter.consume('token', 0);
  for (let i = 0; i < 100; i++) limiter.consume('token', 30_000);
  assert.equal(limiter.consume('token', 60_000).allowed, true);
});

test('キーごとに別に数える', () => {
  const limiter = newLimiter();
  for (let i = 0; i < 60; i++) limiter.consume('a', 0);
  assert.equal(limiter.consume('a', 1).allowed, false);
  assert.equal(limiter.consume('b', 1).allowed, true);
});
