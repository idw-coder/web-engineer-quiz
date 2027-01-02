import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import { ProvisionedThroughputExceededException } from '@aws-sdk/client-dynamodb';

delete process.env.DYNAMODB;
process.env.TABLE_PREFIX = `test-search-${Date.now()}`;
const { createTables, db } = await import('@/lib/server/db');
const catalog = await import('@/lib/server/catalog');
const quiz = await import('@/lib/server/quiz');
const { app } = await import('@/lib/server/api');
const { SEARCH_RETRY_MS, SEARCH_TTL_MS, searchQuizzes } = await import('@/lib/server/search');

const choices = [{ choice_text: 'A', is_correct: true }, { choice_text: 'B', is_correct: false }];
const create = (slug: string, category_id: number, question: string, explanation?: string, tags: string[] = []) =>
  quiz.createQuiz(1, { category_id, slug, question, explanation, choices, tags });

// 一覧の読み込みを数え、必要なときだけ失敗させる
let listingReads = 0;
let strongReads = 0;
let onListingRead: (() => void) | undefined;
db.middlewareStack.add((next, context) => async (args) => {
  const input = JSON.stringify(args.input);
  if (context.commandName === 'QueryCommand' && input.includes('CATQUIZ#')) {
    listingReads++;
    if (input.includes('"ConsistentRead":true')) strongReads++;
    onListingRead?.();
  }
  return next(args);
}, { step: 'initialize' });

// テストごとに時刻を進め、前のテストのキャッシュを使わせない
let now = Date.now();
let a: number;
let b: number;
before(async () => {
  await createTables();
  a = await catalog.createCategory(1, { slug: 'a', category_name: 'A' });
  b = await catalog.createCategory(1, { slug: 'b', category_name: 'B' });
  await catalog.createTag({ slug: 's3', name: 'S3' });
});
beforeEach(() => { now += SEARCH_TTL_MS * 10; onListingRead = undefined; listingReads = 0; strongReads = 0; });
const ids = async (q: string, at = now) => (await searchQuizzes(q, at)).map(({ id }) => id);

test('上限を超えて断られ、前のデータもなければ、1分間は読まずに断る', async () => {
  onListingRead = () => { throw new ProvisionedThroughputExceededException({ message: 'test', $metadata: {} }); };
  await assert.rejects(searchQuizzes('x', now), { kind: 'busy' });
  listingReads = 0;
  await assert.rejects(searchQuizzes('x', now + SEARCH_RETRY_MS - 1), { kind: 'busy' });
  assert.equal(listingReads, 0);
  onListingRead = undefined;
  assert.deepEqual(await ids('x', now + SEARCH_RETRY_MS), []);
});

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
  assert.equal(strongReads, 0);
  assert.deepEqual((await searchQuizzes('バケット', now))[0], {
    id: first.id, slug: 'q1', category_id: b, category_slug: 'b', category_name: 'B', question: 'Ｓ３とは', tags: first.tags,
  });
});

test('5分間は読み直さず、過ぎたら変更・削除が反映される。同時の検索は1回の読み込みを共有する', async () => {
  const target = await create('ttl', a, 'ttl-word');
  const gone = await catalog.createCategory(1, { slug: 'gone', category_name: 'Gone' });
  const inGone = await create('in-gone', gone, 'ttl-word');
  const results = await Promise.all([ids('ttl-word'), ids('ttl-word'), ids('ttl-word')]);
  assert.deepEqual(results, Array(3).fill([target.id, inGone.id]));
  assert.equal(listingReads, 3);
  await quiz.updateQuiz(target.id, { question: 'changed', explanation: 'new-word' });
  await catalog.deleteCategory(gone);
  assert.deepEqual(await ids('ttl-word', now + SEARCH_TTL_MS - 1), [target.id, inGone.id]);
  assert.deepEqual(await ids('ttl-word', now + SEARCH_TTL_MS), []);
  assert.deepEqual(await ids('new-word', now + SEARCH_TTL_MS), [target.id]);
  await quiz.deleteQuiz(target.id);
  assert.deepEqual(await ids('new-word', now + SEARCH_TTL_MS * 2), []);
});

test('上限を超えたら前のデータで探し、それ以外の失敗はエラーにする', async () => {
  const target = await create('stale', a, 'stale-word');
  assert.deepEqual(await ids('stale-word'), [target.id]);
  onListingRead = () => { throw new Error('other'); };
  await assert.rejects(searchQuizzes('stale-word', now + SEARCH_TTL_MS), /other/);
  onListingRead = () => { throw new ProvisionedThroughputExceededException({ message: 'test', $metadata: {} }); };
  assert.deepEqual(await ids('stale-word', now + SEARCH_TTL_MS), [target.id]);
});

test('HTTP: q で検索できる', async () => {
  const response = await app.request(`/api/quiz/search?q=${encodeURIComponent(' zzz-none ')}`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), []);
});
