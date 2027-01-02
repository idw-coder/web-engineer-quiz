import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { hc } from 'hono/client';
import { GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';

// テーブル名は db.ts の読み込み時に決まるので、先に接頭辞を設定してから読み込む。AWS で試すときは、作った直後の空のテーブルを使う
if (process.env.DYNAMODB !== 'aws') process.env.TABLE_PREFIX = `test-${Date.now()}`;
process.env.FRONTEND_URL = 'https://site.example';
const { QUIZ_TABLE, USER_TABLE, createTables, db } = await import('@/lib/server/db');
const quiz = await import('@/lib/server/quiz');
const user = await import('@/lib/server/user');
const { app } = await import('@/lib/server/api');

const input = (slug: string, extra = {}) => ({
  category_id: 1, slug, question: `Q ${slug}`, explanation: 'E', tags: ['s3'],
  choices: [{ choice_text: 'A', is_correct: true }, { choice_text: 'B', is_correct: false }], ...extra,
});
const agentQuiz = (slug: string, question = `Q ${slug}`) => ({
  slug, question, explanation: 'E', tags: ['s3'], choices: [{ text: 'A', is_correct: true }, { text: 'B', is_correct: false }],
});
const isKind = (kind: string) => (error: unknown) => error instanceof quiz.QuizError && error.kind === kind;
const count = <T,>(values: T[], predicate: (value: T) => boolean) => values.filter(predicate).length;

before(async () => {
  await createTables();
  assert.equal((await quiz.getCategories()).length, 0, 'データの入ったテーブルでは実行しない');
  const put = (Item: Record<string, unknown>) => db.send(new PutCommand({ TableName: QUIZ_TABLE, Item }));
  await put({ ...quiz.keys.category(1), id: 1, slug: 'aws-basic', category_name: 'AWS', description: null, display_order: 1 });
  await put({ ...quiz.keys.category(2), id: 2, slug: 'other', category_name: 'Other', description: null, display_order: 2 });
  await put({ ...quiz.keys.tag(1), id: 1, slug: 's3', name: 'S3' });
  await put({ ...quiz.keys.tagSlug('s3'), id: 1 });
  await put({ pk: 'COUNTER', sk: 'TAG', value: 1 });
  await put({ pk: 'COUNTER', sk: 'CATEGORY', value: 2 });
  await put({ pk: 'COUNTER', sk: 'QUIZ', value: 496 });
});

test('番号は496の続きになり、同時に20問登録しても重複しない', async () => {
  const created = await Promise.all(Array.from({ length: 20 }, (_, i) => quiz.createQuiz(1, input(`parallel-${i}`))));
  assert.deepEqual(created.map((q) => q.id).sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => 497 + i));
});

test('同じslugを同時に登録すると1件だけ成功する。大文字違いも同じslugとして扱う', async () => {
  const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => quiz.createQuiz(1, input(i % 2 ? 'same-slug' : 'SAME-slug'))));
  assert.equal(count(results, (r) => r.status === 'fulfilled'), 1);
  for (const r of results) if (r.status === 'rejected') assert.ok(isKind('slug_conflict')(r.reason));
});

test('更新: slugとカテゴリーを変えると、一覧と予約も一緒に変わる', async () => {
  const a = await quiz.createQuiz(1, input('before'));
  await quiz.createQuiz(1, input('taken'));
  await assert.rejects(quiz.updateQuiz(a.id, { slug: 'taken' }), isKind('slug_conflict'));
  const updated = await quiz.updateQuiz(a.id, { slug: 'after', category_id: 2, tags: [] });
  assert.deepEqual([updated.slug, updated.category_id, updated.tags, updated.question], ['after', 2, [], 'Q before']);
  assert.ok(!(await quiz.getCategoryQuizzes(1)).some((q) => q.id === a.id));
  assert.ok((await quiz.getCategoryQuizzes(2)).some((q) => q.id === a.id));
  await quiz.createQuiz(1, input('before'));
});

test('同時に別の項目を更新しても、両方の変更が残る', async () => {
  const a = await quiz.createQuiz(1, input('concurrent-update'));
  await Promise.all([quiz.updateQuiz(a.id, { question: 'new question' }), quiz.updateQuiz(a.id, { explanation: 'new explanation' })]);
  const result = await quiz.getQuiz(a.id);
  assert.deepEqual([result.question, result.explanation], ['new question', 'new explanation']);
});

test('削除すると取得と一覧から消え、slugは再利用できない', async () => {
  const a = await quiz.createQuiz(1, input('to-delete'));
  await quiz.deleteQuiz(a.id);
  await assert.rejects(quiz.getQuiz(a.id), isKind('not_found'));
  assert.ok(!(await quiz.getCategoryQuizzes(1)).some((q) => q.id === a.id));
  await assert.rejects(quiz.createQuiz(1, input('to-delete')), isKind('slug_conflict'));
});

test('存在しないカテゴリーとタグは登録できない', async () => {
  await assert.rejects(quiz.createQuiz(1, input('x', { category_id: 99 })), isKind('category_not_found'));
  await assert.rejects(quiz.createQuiz(1, input('x', { tags: ['nope'] })), isKind('tag_not_found'));
});

test('エージェント登録: 再送、衝突、問題文の重複、全問まとめての取り消し', async () => {
  const body = { category: 'aws-basic', quizzes: [agentQuiz('agent-1'), agentQuiz('agent-2')] };
  const first = await quiz.createAgentQuizzes(body);
  assert.equal(first.kind, 'created');
  const again = await quiz.createAgentQuizzes(body);
  assert.equal(again.kind, 'already_created');
  assert.deepEqual('quizzes' in again && again.quizzes, 'quizzes' in first && first.quizzes);
  assert.equal((await quiz.createAgentQuizzes({ category: 'aws-basic', quizzes: [agentQuiz('agent-3'), agentQuiz('agent-1', 'changed')] })).kind, 'slug_conflict');
  assert.ok(!(await quiz.getCategoryQuizzes(1)).some((q) => q.slug === 'agent-3'));
  assert.equal((await quiz.createAgentQuizzes({ category: 'aws-basic', quizzes: [agentQuiz('agent-4', 'Q agent-1')] })).kind, 'duplicate_question');
});

test('エージェント登録: 同じ問題文を別のslugで同時に送っても1件だけ登録される', async () => {
  const results = await Promise.all(Array.from({ length: 5 }, (_, i) =>
    quiz.createAgentQuizzes({ category: 'aws-basic', quizzes: [agentQuiz(`dup-${i}`, 'same question')] })));
  assert.equal(count(results, (r) => r.kind === 'created'), 1);
  assert.equal(count(results, (r) => r.kind === 'duplicate_question'), 4);
});

test('エージェント登録: 30問を1回で登録でき、同時に送っても1日100問を超えない', async () => {
  const send = (name: string, size: number) => quiz.createAgentQuizzes({
    category: 'aws-basic', quizzes: Array.from({ length: size }, (_, i) => agentQuiz(`${name}-${i}`)),
  });
  // ここまでに3問登録済み。30問 × 3 で93問になり、4本目は上限を超える
  const results = await Promise.all(['a', 'b', 'c', 'd'].map((name) => send(`bulk-${name}`, 30)));
  assert.equal(count(results, (r) => r.kind === 'created'), 3);
  assert.equal(count(results, (r) => r.kind === 'daily_limit_exceeded'), 1);
});

test('同時に初回ログインしても、ユーザーは1人だけ作られる', async () => {
  const users = await Promise.all(Array.from({ length: 10 }, () => user.findOrCreateGoogleUser({ sub: 'g1', email: 'dummy1@example.com', name: 'D' })));
  assert.equal(new Set(users.map((u) => u.id)).size, 1);
  await assert.rejects(user.findOrCreateGoogleUser({ sub: 'g-other', email: 'DUMMY1@example.com' }), user.UserError);
});

test('Google未連携の既存ユーザーは、同じメールで連携される', async () => {
  const at = new Date().toISOString();
  await db.send(new PutCommand({ TableName: USER_TABLE, Item: { ...user.keys.user(900), id: 900, name: 'M', email: 'ms@example.com', role: 'admin', createdAt: at, updatedAt: at } }));
  await db.send(new PutCommand({ TableName: USER_TABLE, Item: { pk: 'EMAIL#ms@example.com', sk: 'EMAIL', userId: 900 } }));
  const linked = await user.findOrCreateGoogleUser({ sub: 'g2', email: 'ms@example.com' });
  assert.deepEqual([linked.id, linked.role, linked.googleId], [900, 'admin', 'g2']);
});

test('セッション: 期限切れ、ログアウト、削除済みユーザーは無効。トークン本体は保存しない', async () => {
  const u = await user.findOrCreateGoogleUser({ sub: 'g3', email: 'dummy3@example.com' });
  const token = await user.createSession(u.id);
  assert.equal((await user.findSessionUser(token))?.userId, u.id);
  assert.equal(await user.findSessionUser(token, Date.now() + 7 * 24 * 60 * 60 * 1000 + 1), null);
  assert.equal((await db.send(new GetCommand({ TableName: USER_TABLE, Key: { pk: `SESSION#${token}`, sk: 'SESSION' } }))).Item, undefined);
  const second = await user.createSession(u.id);
  await user.deleteSession(token);
  assert.equal(await user.findSessionUser(token), null);
  await db.send(new UpdateCommand({ TableName: USER_TABLE, Key: { ...user.keys.user(u.id) }, UpdateExpression: 'SET deletedAt = :now', ExpressionAttributeValues: { ':now': new Date().toISOString() } }));
  assert.equal(await user.findSessionUser(second), null);
});

test('回答履歴: 同時に送っても二重に保存されず、新しい順に返る', async () => {
  const answer = { quizId: 1, categoryId: 1, isCorrect: true, answeredAt: '2026-12-01T00:00:00.123Z' };
  const added = await Promise.all(Array.from({ length: 5 }, () => user.addAnswer(77, answer)));
  assert.equal(count(added, Boolean), 1);
  assert.equal(await user.addAnswer(77, { ...answer, quizId: 2 }), true);
  await user.addAnswer(77, { ...answer, answeredAt: '2026-12-02T00:00:00Z' });
  const answers = await user.getAnswers(77);
  assert.equal(answers.length, 3);
  assert.equal(answers[0]?.answeredAt, '2026-12-02T00:00:00.000Z');
});

test('Hono: 型付きクライアントから、権限の確認と登録ができる', async () => {
  const client = (token?: string) => hc<typeof app>('http://local', {
    fetch: (url: RequestInfo | URL, init?: RequestInit) => app.request(String(url), init),
    headers: token ? { cookie: `session=${token}`, origin: 'https://site.example' } : {},
  });
  const body = input('via-hono');
  assert.equal((await client().api.quiz.$post({ json: body })).status, 401);
  const normal = await user.findOrCreateGoogleUser({ sub: 'g4', email: 'dummy4@example.com' });
  assert.equal((await client(await user.createSession(normal.id)).api.quiz.$post({ json: body })).status, 403);
  const admin = client(await user.createSession(900));
  const created = await admin.api.quiz.$post({ json: body });
  assert.equal(created.status, 201);
  const { id } = (await created.json()) as { id: number };
  const fetched = await client().api.quiz[':id{[0-9]+}'].$get({ param: { id: String(id) } });
  assert.equal(((await fetched.json()) as { slug: string }).slug, 'via-hono');
  assert.equal((await admin.api.quiz.$post({ json: body })).status, 409);
  const answer = { quizId: id, categoryId: 1, isCorrect: true, answeredAt: '2026-12-03T00:00:00Z' };
  assert.equal((await admin.api.quiz.history.$post({ json: answer })).status, 201);
  assert.equal((await admin.api.quiz.history.$post({ json: answer })).status, 200);
});
