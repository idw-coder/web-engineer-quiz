import assert from 'node:assert/strict';
import { before, test } from 'node:test';

delete process.env.DYNAMODB;
process.env.TABLE_PREFIX = `test-search-${Date.now()}`;
const { createTables } = await import('@/lib/server/db');
const catalog = await import('@/lib/server/catalog');
const quiz = await import('@/lib/server/quiz');
const { app } = await import('@/lib/server/api');
const { searchQuizzes } = await import('@/lib/server/search');

const choices = [{ choice_text: 'A', is_correct: true }, { choice_text: 'B', is_correct: false }];
const create = (slug: string, category_id: number, question: string, explanation?: string, tags: string[] = []) =>
  quiz.createQuiz(1, { category_id, slug, question, explanation, choices, tags });

let a: number;
let b: number;
before(async () => {
  await createTables();
  a = await catalog.createCategory(1, { slug: 'a', category_name: 'A' });
  b = await catalog.createCategory(1, { slug: 'b', category_name: 'B' });
  await catalog.createTag({ slug: 's3', name: 'S3' });
});
const ids = async (q: string) => (await searchQuizzes(q)).map(({ id }) => id);

test('問題文と解説文から、全角半角と大文字小文字を区別せずに探し、番号順に返す。解説文は返さない', async () => {
  const doc = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'バケットの説明' }] }] });
  const first = await create('q1', b, 'Ｓ３とは', doc, ['s3']);
  const second = await create('q2', a, '保存先は', '答えは s3 の 100%');
  assert.deepEqual(await ids('S3'), [first.id, second.id]);
  assert.deepEqual(await ids('バケット'), [first.id]);
  assert.deepEqual(await ids('ばけっと'), [first.id]);
  assert.deepEqual(await ids('パケット'), []);
  assert.deepEqual(await ids('paragraph'), []);
  assert.deepEqual(await ids('%'), [second.id]);
  assert.deepEqual((await searchQuizzes('バケット'))[0], {
    id: first.id, slug: 'q1', category_id: b, category_slug: 'b', category_name: 'B', question: 'Ｓ３とは', tags: first.tags,
  });
});

test('変更と削除が、次の検索に出る', async () => {
  const target = await create('word', a, 'old-word');
  const gone = await catalog.createCategory(1, { slug: 'gone', category_name: 'Gone' });
  const inGone = await create('in-gone', gone, 'old-word');
  assert.deepEqual(await ids('old-word'), [target.id, inGone.id]);
  await quiz.updateQuiz(target.id, { question: 'changed', explanation: 'new-word' });
  await catalog.deleteCategory(gone);
  assert.deepEqual(await ids('old-word'), []);
  assert.deepEqual(await ids('new-word'), [target.id]);
  await quiz.deleteQuiz(target.id);
  assert.deepEqual(await ids('new-word'), []);
});

test('HTTP: q で検索できる', async () => {
  const response = await app.request(`/api/quiz/search?q=${encodeURIComponent(' zzz-none ')}`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), []);
});
