import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

test('URLの読み替え', () => {
  const context = vm.createContext({});
  vm.runInContext(readFileSync('infra/rewrite.js', 'utf8'), context);
  const convert = (uri: string) => (context.handler as (event: unknown) => { uri: string })({ request: { uri } }).uri;
  assert.deepEqual(['/', '/about', '/about/', '/quiz/aws-basic/205', '/_next/a.js', '/v1.0/page'].map(convert),
    ['/', '/about.html', '/about.html', '/quiz/aws-basic/205.html', '/_next/a.js', '/v1.0/page.html']);
});
