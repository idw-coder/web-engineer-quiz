import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import { ProvisionedThroughputExceededException } from '@aws-sdk/client-dynamodb';

delete process.env.DYNAMODB;
process.env.TABLE_PREFIX = `test-listings-${Date.now()}`;
const { createTables, db } = await import('@/lib/server/db');
const catalog = await import('@/lib/server/catalog');
const quiz = await import('@/lib/server/quiz');
const { LISTING_TTL_MS, getListings, invalidateListings } = await import('@/lib/server/listings');
const { app } = await import('@/lib/server/api');

const choices = [{ choice_text: 'A', is_correct: true }, { choice_text: 'B', is_correct: false }];
const create = (slug: string, category_id: number, tags: string[] = []) => quiz.createQuiz(1, { category_id, slug, question: slug, choices, tags });
const throttled = () => new ProvisionedThroughputExceededException({ message: 'test', $metadata: {} });

// 一覧の読み込みを数え、必要なときだけ失敗や待ちを差し込む。afterRead は、読み終えてから返すまでの間に動く
let reads: { strong: boolean }[] = [];
let onRead: (() => void) | undefined;
let afterRead: (() => Promise<void>) | undefined;
db.middlewareStack.add((next, context) => async (args) => {
  const input = JSON.stringify(args.input);
  if (context.commandName !== 'QueryCommand' || !input.includes('CATQUIZ#')) return next(args);
  reads.push({ strong: input.includes('"ConsistentRead":true') });
  onRead?.();
  const result = await next(args);
  await afterRead?.();
  return result;
}, { step: 'initialize' });

let a: number;
let b: number;
before(async () => {
  await createTables();
  a = await catalog.createCategory(1, { slug: 'a', category_name: 'A' });
  b = await catalog.createCategory(1, { slug: 'b', category_name: 'B' });
  await catalog.createTag({ slug: 's3', name: 'S3' });
  await catalog.createTag({ slug: 'ec2', name: 'EC2' });
});
beforeEach(() => { reads = []; onRead = undefined; afterRead = undefined; });

const shown = async () => {
  const [categories, tags] = await Promise.all([catalog.getCategoriesWithCount(), catalog.getTagsWithCount()]);
  return Object.fromEntries([...categories, ...tags].map(({ slug, quiz_count }) => [slug, quiz_count]));
};
const slugs = async (categoryId: number, now?: number) => (await getListings(categoryId, now)).map((row) => row.slug);

test('登録、変更、カテゴリーの移動、削除、エージェント登録の直後に、一覧と問題数が合う', async () => {
  const first = await create('q1', a, ['s3']);
  assert.deepEqual(await shown(), { a: 1, b: 0, s3: 1, ec2: 0 });
  await quiz.updateQuiz(first.id, { category_id: b, tags: ['ec2'] });
  assert.deepEqual(await shown(), { a: 0, b: 1, s3: 0, ec2: 1 });
  await quiz.deleteQuiz(first.id);
  assert.deepEqual(await shown(), { a: 0, b: 0, s3: 0, ec2: 0 });
  const body = { category: 'a', quizzes: ['g1', 'g2'].map((slug) => ({ slug, question: slug, explanation: 'E', tags: ['s3'], choices: [{ text: 'A', is_correct: true }, { text: 'B', is_correct: false }] })) };
  assert.equal((await quiz.createAgentQuizzes(body)).kind, 'created');
  assert.deepEqual(await shown(), { a: 2, b: 0, s3: 2, ec2: 0 });
});

test('5分間は読み直さず、変更したカテゴリーだけを強い整合で読み直す', async () => {
  const now = Date.now();
  await shown();
  reads = [];
  await shown();
  assert.equal(reads.length, 0);
  await create('only-a', a);
  await shown();
  assert.deepEqual(reads, [{ strong: true }]);
  reads = [];
  await getListings(a, now + LISTING_TTL_MS * 2);
  assert.deepEqual(reads, [{ strong: false }]);
});

test('同時の表示は1回の読み込みを共有する', async () => {
  invalidateListings(a);
  const results = await Promise.all([slugs(a), slugs(a), slugs(a)]);
  assert.equal(reads.length, 1);
  assert.deepEqual(results[0], results[2]);
});

test('読み込みの途中で登録されても、登録後の表示に古い一覧を使わない', async () => {
  invalidateListings(a);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const reached = new Promise<void>((resolve) => { afterRead = () => { afterRead = undefined; resolve(); return gate; }; });
  const old = slugs(a);
  await reached;
  await create('during-read', a);
  assert.ok((await slugs(a)).includes('during-read'));
  release();
  assert.ok(!(await old).includes('during-read'));
  assert.ok((await slugs(a)).includes('during-read'));
});

test('カテゴリーを削除すると、その問題はタグの問題数からも除かれる', async () => {
  const id = await catalog.createCategory(1, { slug: 'gone', category_name: 'Gone' });
  await create('in-gone', id, ['ec2']);
  assert.equal((await shown()).ec2, 1);
  await catalog.deleteCategory(id);
  assert.equal((await shown()).ec2, 0);
});

test('上限を超えたら前の一覧を1分使い、そのあと変更を読む', async () => {
  const old = await slugs(b);
  await create('throttled', b);
  const now = Date.now();
  onRead = () => { throw throttled(); };
  assert.deepEqual(await slugs(b, now), old);
  reads = [];
  assert.deepEqual(await slugs(b, now + 59_000), old);
  assert.equal(reads.length, 0);
  onRead = undefined;
  assert.deepEqual(await slugs(b, now + 61_000), [...old, 'throttled']);
  assert.deepEqual(reads, [{ strong: true }]);
});

test('前の一覧がないときの上限超過と、それ以外の失敗は、エラーにする。次の表示では読み直す', async () => {
  const fresh = await catalog.createCategory(1, { slug: 'fresh', category_name: 'Fresh' });
  onRead = () => { throw throttled(); };
  assert.equal((await app.request(`/api/quiz/category/${fresh}/quizzes`)).status, 503);
  onRead = () => { throw new Error('other'); };
  invalidateListings(a);
  await assert.rejects(getListings(a), /other/);
  onRead = undefined;
  assert.deepEqual(await slugs(fresh), []);
  assert.ok((await slugs(a)).length > 0);
});
