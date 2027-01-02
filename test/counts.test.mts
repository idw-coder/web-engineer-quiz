import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import { ProvisionedThroughputExceededException } from '@aws-sdk/client-dynamodb';
import { DeleteCommand } from '@aws-sdk/lib-dynamodb';

delete process.env.DYNAMODB;
process.env.TABLE_PREFIX = `test-counts-${Date.now()}`;
const { QUIZ_TABLE, createTables, db } = await import('@/lib/server/db');
const catalog = await import('@/lib/server/catalog');
const quiz = await import('@/lib/server/quiz');

const choices = [{ choice_text: 'A', is_correct: true }, { choice_text: 'B', is_correct: false }];
const create = (slug: string, category_id: number, tags: string[] = []) => quiz.createQuiz(1, { category_id, slug, question: slug, choices, tags });
const savedCounts = () => quiz.getItem<{ version: number; at?: number; categories?: Record<string, number> }>(quiz.keys.counts);
const throttled = () => new ProvisionedThroughputExceededException({ message: 'test', $metadata: {} });

// 一覧の読み込みを数え、必要なときだけ失敗や待ちを差し込む
let listingReads = 0;
let onListingRead: (() => Promise<void> | void) | undefined;
let onInvalidate: (() => void) | undefined;
db.middlewareStack.add((next, context) => async (args) => {
  const input = JSON.stringify(args.input);
  if (context.commandName === 'QueryCommand' && input.includes('CATQUIZ#')) { listingReads++; await onListingRead?.(); }
  if (context.commandName === 'UpdateItemCommand' || context.commandName === 'UpdateCommand') if (input.includes('COUNTS')) onInvalidate?.();
  return next(args);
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
beforeEach(() => { onListingRead = undefined; onInvalidate = undefined; });

const shown = async () => {
  const [categories, tags] = await Promise.all([catalog.getCategoriesWithCount(), catalog.getTagsWithCount()]);
  return Object.fromEntries([...categories, ...tags].map(({ slug, quiz_count }) => [slug, quiz_count]));
};

test('登録、変更、削除、エージェント登録の直後に、問題数が合う', async () => {
  const first = await create('q1', a, ['s3']);
  assert.deepEqual(await shown(), { a: 1, b: 0, s3: 1, ec2: 0 });
  await quiz.updateQuiz(first.id, { category_id: b, tags: ['ec2'] });
  assert.deepEqual(await shown(), { a: 0, b: 1, s3: 0, ec2: 1 });
  await quiz.deleteQuiz(first.id);
  assert.deepEqual(await shown(), { a: 0, b: 0, s3: 0, ec2: 0 });
  const body = { category: 'a', quizzes: ['g1', 'g2'].map((slug) => ({ slug, question: slug, explanation: 'E', tags: ['s3'], choices: [{ text: 'A', is_correct: true }, { text: 'B', is_correct: false }] })) };
  assert.equal((await quiz.createAgentQuizzes(body)).kind, 'created');
  assert.deepEqual(await shown(), { a: 2, b: 0, s3: 2, ec2: 0 });
  const { version } = (await savedCounts())!;
  assert.equal((await quiz.createAgentQuizzes(body)).kind, 'already_created');
  assert.equal((await savedCounts())!.version, version);
});

test('保存した数がある間は全問を読まず、期限が切れたら数え直す', async () => {
  await catalog.getCounts();
  listingReads = 0;
  await shown();
  assert.equal(listingReads, 0);
  await catalog.getCounts(Date.now() + catalog.COUNTS_TTL_MS + 1000);
  assert.ok(listingReads > 0);
});

test('カテゴリーを削除すると、その問題はタグの問題数からも除かれる', async () => {
  const id = await catalog.createCategory(1, { slug: 'gone', category_name: 'Gone' });
  await create('in-gone', id, ['ec2']);
  assert.equal((await shown()).ec2, 1);
  await catalog.deleteCategory(id);
  assert.equal((await shown()).ec2, 0);
});

/** 一覧を読み終え、保存する直前で止まった数え直しを作る。finish を呼ぶと、古い数のまま保存しようとする */
async function startSlowCount() {
  const real = db.send.bind(db);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let reached!: () => void;
  const waiting = new Promise<void>((resolve) => { reached = resolve; });
  db.send = (async (command: { input: { Item?: { pk?: string } } }) => {
    if (command.input.Item?.pk === 'COUNTS') { db.send = real as typeof db.send; reached(); await gate; }
    return (real as (value: unknown) => Promise<unknown>)(command);
  }) as typeof db.send;
  const counting = catalog.getCounts();
  await waiting;
  return { finish: async () => { release(); await counting; } };
}

test('数え直しの間に登録されたら、古い数は保存されない', async () => {
  await quiz.invalidateCounts();
  const slow = await startSlowCount();
  await create('during-count', a);
  await slow.finish();
  assert.equal((await savedCounts())!.at, undefined);
  assert.equal((await shown()).a, 3);
});

test('無効化に失敗しても登録は成功し、遅れて終わった古い数え直しは新しい数を上書きしない', async () => {
  await quiz.invalidateCounts();
  const slow = await startSlowCount();
  onInvalidate = () => { throw new Error('test'); };
  await create('invalidate-failed', a);
  assert.equal((await shown()).a, 4);
  await slow.finish();
  assert.equal((await savedCounts())!.categories![a], 4);
});

test('読み込みの上限を超えたら古い数を返し、1分間は数え直さない', async () => {
  const before = await shown();
  await create('throttled', a);
  onListingRead = () => { throw throttled(); };
  assert.deepEqual(await shown(), before);
  listingReads = 0;
  assert.deepEqual(await shown(), before);
  assert.equal(listingReads, 0);
  onListingRead = undefined;
  await catalog.getCounts(Date.now() + 61_000);
  assert.equal((await savedCounts())!.categories![a], before.a! + 1);
});

test('古い数がないときと、上限超過以外の失敗は、エラーにする', async () => {
  onListingRead = () => { throw new Error('other'); };
  await quiz.invalidateCounts();
  await assert.rejects(catalog.getCounts(), /other/);
  await db.send(new DeleteCommand({ TableName: QUIZ_TABLE, Key: quiz.keys.counts }));
  onListingRead = () => { throw throttled(); };
  await assert.rejects(catalog.getCounts(), ProvisionedThroughputExceededException);
});
