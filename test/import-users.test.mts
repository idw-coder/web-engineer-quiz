import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { before, test } from 'node:test';

import type { UserSource } from '../scripts/dynamodb/user-items.mts';

delete process.env.DYNAMODB;
process.env.TABLE_PREFIX = `test-import-${Date.now()}`;
const { USER_TABLE, batchWrite, createTables } = await import('@/lib/server/db');
const payment = await import('@/lib/server/payment');
const user = await import('@/lib/server/user');
const { toUserItems } = await import('../scripts/dynamodb/user-items.mts');
const { parseMode, syncTable } = await import('../scripts/dynamodb/sync.mts');

// 人物はすべて架空
const at = '2026-03-01T01:02:03.456789Z';
const row = (id: number, extra = {}) => ({ id, name: `N${id}`, email: `user${id}@example.com`, googleId: null, microsoftId: null, stripeCustomerId: null, createdAt: at, updatedAt: at, deletedAt: null, ...extra });
const token = 'dummy-token';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const pay = (userId: number, n: number, intent: string | null = null) => ({ userId, stripeSessionId: `cs_${n}`, stripePaymentIntentId: intent, status: 'pending', amount: 500, currency: 'jpy', description: null, createdAt: `2026-03-0${n}T00:00:00.000000Z`, updatedAt: at });
const source = (): UserSource => ({
  users: [
    row(1, { email: 'Mixed@Example.com', googleId: 'g1', stripeCustomerId: 'cus_1' }), row(2, { microsoftId: 'm2' }),
    row(5, { googleId: 'g5', deletedAt: at }),
  ],
  meta: [{ userId: 1, metaKey: 'role', metaValue: 'admin' }],
  sessions: [
    { id: hash(token), userId: 1, expiresAt: new Date(Date.now() + 86_400_000).toISOString().replace('Z', '000Z') },
    { id: hash('old'), userId: 1, expiresAt: '2026-01-01T00:00:00.000000Z' },
  ],
  answers: [
    { userId: 1, quizId: 10, categoryId: 3, isCorrect: 1, answeredAt: '2026-03-01T00:00:00.000000Z' },
    { userId: 1, quizId: 11, categoryId: 3, isCorrect: 0, answeredAt: '2026-03-02T00:00:00.000000Z' },
    { userId: 99, quizId: 10, categoryId: 3, isCorrect: 1, answeredAt: '2026-03-01T00:00:00.000000Z' },
  ],
  payments: [pay(1, 1), pay(1, 2, 'pi_2')],
  nextUserId: 9,
});

before(async () => {
  await createTables();
  const { items, counter, skipped } = toUserItems(source());
  assert.deepEqual(skipped, { sessions: 1, answers: 1 });
  const sync = (rows: typeof items, final: boolean) => syncTable(USER_TABLE, rows, [counter], { final, unitsPerSecond: 10 });
  // 予行のあとに、変わった行、増えた行、余分な行があっても、本番の実行で同じ内容になる
  await sync(items.slice(1), false);
  assert.equal(await user.getItem({ pk: 'COUNTER', sk: 'USER' }), undefined);
  await batchWrite(USER_TABLE, [{ ...items[1]!, userId: 77 }, { pk: 'USER#1', sk: 'ANSWER#extra' }].map((Item) => ({ PutRequest: { Item } })));
  await sync(items, true);
  // アプリが使い始めたテーブルは上書きしない
  await assert.rejects(sync([], false), /移行済み/);
});

test('AWS では、予行か本番かを選ばないと実行しない', () => {
  assert.deepEqual([parseMode([], false), parseMode(['--rehearse'], true), parseMode(['--final'], true)], [{ final: true }, { final: false }, { final: true }]);
  for (const args of [[], ['--finall'], ['--rehearse', '--final']]) assert.throws(() => parseMode(args, true), /--rehearse/);
});

test('移したユーザーは、同じGoogleアカウントとログイン状態で使える', async () => {
  const google = await user.findOrCreateGoogleUser({ sub: 'g1', email: 'mixed@example.com' });
  assert.deepEqual([google.id, google.role, google.email, google.createdAt], [1, 'admin', 'Mixed@Example.com', '2026-03-01T01:02:03.456Z']);
  assert.deepEqual(await user.findSessionUser(token), { userId: 1, email: 'Mixed@Example.com', role: 'admin' });
  assert.equal(await user.findSessionUser('old'), null);
});

test('移したあとの連携、変更、番号、削除済みの扱いが今と同じ', async () => {
  assert.equal((await user.findOrCreateGoogleUser({ sub: 'g2', email: 'USER2@example.com' })).id, 2);
  const changed = await user.updateUser(2, { name: 'New' });
  assert.deepEqual([changed.role, changed.microsoftId], ['user', 'm2']);
  assert.equal((await user.findOrCreateGoogleUser({ sub: 'g-new', email: 'new@example.com' })).id, 9);
  await assert.rejects(user.findOrCreateGoogleUser({ sub: 'g5', email: 'user5@example.com' }), user.UserError);
  await assert.rejects(user.findOrCreateGoogleUser({ sub: 'g-other', email: 'user5@example.com' }), user.UserError);
  assert.deepEqual((await user.getUsers()).map(({ id }) => id), [1, 2, 9]);
});

test('回答は重複せず、決済は新しい順に読め、決済のあるユーザーは消せない', async () => {
  assert.deepEqual((await user.getAnswers(1)).map(({ quizId, isCorrect }) => [quizId, isCorrect]), [[11, false], [10, true]]);
  assert.equal(await user.addAnswer(1, { quizId: 10, categoryId: 3, isCorrect: true, answeredAt: '2026-03-01T00:00:00.500Z' }), false);
  assert.deepEqual((await payment.getPayments(1, 1, 10)).payments.map(({ id }) => id), ['cs_2', 'cs_1']);
  await payment.processStripeEvent({ type: 'payment_intent.payment_failed', data: { object: { id: 'pi_2' } } } as never);
  assert.equal((await payment.getPayment(1, 'cs_2')).status, 'failed');
  await assert.rejects(user.deleteUser(1, 2), (error: unknown) => error instanceof user.UserError && error.status === 409);
  await user.deleteUser(2, 1);
});

test('想定外のデータは止め、メッセージに個人情報を出さない', () => {
  const broken: [string, (value: UserSource) => void][] = [
    ['英数字と記号以外', (s) => { s.users[0]!.email = 'é@example.com'; }],
    ['キーの重複', (s) => { s.users[0]!.email = 'USER2@example.com'; }],
    ['キーの重複', (s) => { s.payments[0]!.stripePaymentIntentId = 'pi_2'; }],
    ['role 以外', (s) => { s.meta.push({ userId: 1, metaKey: 'phone', metaValue: 'x' }); }],
    ['知らない role', (s) => { s.meta[0]!.metaValue = 'root'; }],
    ['ユーザーのいない決済', (s) => { s.payments[0]!.userId = 99; }],
  ];
  for (const [message, change] of broken) {
    const value = source();
    change(value);
    assert.throws(() => toUserItems(value), (error: Error) => error.message.startsWith(message) && !error.message.includes('@'), message);
  }
});
