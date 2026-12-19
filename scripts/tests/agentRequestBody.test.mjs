// 実行: pnpm test（node --test scripts/tests/*.test.mjs）
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readJsonBodyWithLimit } from '../../src/lib/server/agentRequestBody.ts';

const post = (body, headers = {}) =>
  new Request('https://example.com/api/agent/quizzes', { method: 'POST', body, headers, duplex: 'half' });

/** 指定したチャンクを順に流す本文（Content-Length なし） */
const streamOf = (chunks) =>
  new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });

test('JSON を読む', async () => {
  assert.deepEqual(await readJsonBodyWithLimit(post('{"a":[1,"あ"]}'), 100), { ok: true, value: { a: [1, 'あ'] } });
});

test('上限ちょうどは読み、1バイトでも超えたら 413', async () => {
  const text = `"${'x'.repeat(8)}"`; // 10バイト
  assert.equal((await readJsonBodyWithLimit(post(text), 10)).ok, true);
  assert.deepEqual(await readJsonBodyWithLimit(post(text), 9), {
    ok: false,
    status: 413,
    error: 'payload_too_large',
  });
});

test('Content-Length が上限を超えていれば本文を読まずに 413', async () => {
  const request = post(streamOf([new TextEncoder().encode('[]')]), { 'content-length': '1000' });
  const result = await readJsonBodyWithLimit(request, 10);
  assert.equal(result.status, 413);
  assert.equal(request.bodyUsed, false);
});

test('Content-Length がなくても、読んだバイト数で 413 にする', async () => {
  const encoder = new TextEncoder();
  const body = streamOf([encoder.encode('["aaaa",'), encoder.encode('"bbbb"]')]);
  assert.equal((await readJsonBodyWithLimit(post(body), 10)).status, 413);
});

test('マルチバイト文字はバイト数で数える', async () => {
  // "あ" は3バイト。引用符と合わせて5バイト
  assert.equal((await readJsonBodyWithLimit(post('"あ"'), 5)).ok, true);
  assert.equal((await readJsonBodyWithLimit(post('"あ"'), 4)).status, 413);
});

test('JSON として読めない・空・UTF-8 として不正なら 400', async () => {
  for (const body of ['{', '', 'undefined', new Uint8Array([0x22, 0xff, 0x22])]) {
    assert.deepEqual(
      await readJsonBodyWithLimit(post(body), 100),
      { ok: false, status: 400, error: 'invalid_json' },
      String(body),
    );
  }
  assert.equal((await readJsonBodyWithLimit(new Request('https://example.com', { method: 'POST' }), 100)).status, 400);
});
