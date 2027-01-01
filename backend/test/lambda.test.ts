import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';

delete process.env.DYNAMODB;
process.env.TABLE_PREFIX = `test-lambda-${Date.now()}`;
process.env.FRONTEND_URL = 'https://site.example';
execFileSync('node', ['scripts/build.mjs']);
const { createTables } = await import('../src/db.ts');
const user = await import('../src/user.ts');
const started = performance.now();
const { handler } = await import(new URL('../dist/lambda.mjs', import.meta.url).href) as { handler: (event: unknown, context: unknown) => Promise<{ statusCode: number; body: string; cookies?: string[]; headers: Record<string, string> }> };
console.log(`束ねたLambdaの読み込み（手元のMac）: ${(performance.now() - started).toFixed(0)}ms`);

const invoke = (method: string, path: string, options: { cookies?: string[]; body?: string } = {}) => handler({
  version: '2.0', routeKey: 'ANY /api/{proxy+}', rawPath: path, rawQueryString: '', headers: { host: 'abc.execute-api.ap-northeast-1.amazonaws.com', 'content-type': 'application/json', origin: 'https://site.example' },
  requestContext: { http: { method, path, sourceIp: '127.0.0.1', protocol: 'HTTP/1.1', userAgent: 'test' }, domainName: 'abc.execute-api.ap-northeast-1.amazonaws.com', stage: '$default', requestId: '1', timeEpoch: 0 },
  isBase64Encoded: false, ...options,
}, {});

test('API Gateway の形式で、Cookieの受け渡しと404・401が正しく動く', async () => {
  await createTables();
  assert.equal((await invoke('GET', '/api/quiz/1')).statusCode, 404);
  assert.equal((await invoke('GET', '/api/quiz/history')).statusCode, 401);
  const { id } = await user.findOrCreateGoogleUser({ sub: 's', email: 's@example.com' });
  const cookies = ['other=1', `session=${await user.createSession(id)}`];
  const added = await invoke('POST', '/api/quiz/history', { cookies, body: JSON.stringify({ quizId: 1, categoryId: 1, isCorrect: true, answeredAt: '2026-12-01T00:00:00Z' }) });
  assert.equal(added.statusCode, 201);
  assert.equal(JSON.parse((await invoke('GET', '/api/quiz/history', { cookies })).body).length, 1);
  const logout = await invoke('POST', '/api/auth/logout', { cookies });
  const setCookie = logout.cookies ?? [logout.headers['set-cookie']];
  assert.match(String(setCookie), /session=;.*Max-Age=0/);
  assert.equal((await invoke('GET', '/api/auth/me', { cookies })).statusCode, 401);
});
