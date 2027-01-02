import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { before, mock, test } from 'node:test';
import { DeleteCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import Stripe from 'stripe';

import { classifyResponse } from '../scripts/quiz-add.mjs';

delete process.env.DYNAMODB;
process.env.TABLE_PREFIX = `test-admin-${Date.now()}`;
const agentToken = 'qz_test';
Object.assign(process.env, {
  FRONTEND_URL: 'https://site.example', GOOGLE_CLIENT_ID: 'client', GOOGLE_CLIENT_SECRET: 'secret',
  STRIPE_SECRET_KEY: 'sk_test_dummy', STRIPE_WEBHOOK_SECRET: 'whsec_dummy',
  QUIZ_AGENT_TOKEN_SHA256: createHash('sha256').update(agentToken).digest('hex'),
});
const { USER_TABLE, createTables, db } = await import('@/lib/server/db');
const catalog = await import('@/lib/server/catalog');
const payment = await import('@/lib/server/payment');
const quiz = await import('@/lib/server/quiz');
const user = await import('@/lib/server/user');
const { app } = await import('@/lib/server/api');

const choices = [{ choice_text: 'A', is_correct: true }, { choice_text: 'B', is_correct: false }];
const login = (name: string) => user.findOrCreateGoogleUser({ sub: name, email: `${name}@example.com` });
const isStatus = (status: number) => (error: unknown) => error instanceof user.UserError && error.status === status;
const isKind = (kind: string) => (error: unknown) => error instanceof quiz.QuizError && error.kind === kind;
const count = <T,>(values: T[], predicate: (value: T) => boolean) => values.filter(predicate).length;
const event = (type: string, object: object) => ({ type, data: { object } }) as unknown as Stripe.Event;
let categoryId: number;
let adminToken: string;

before(async () => {
  await createTables();
  const at = new Date().toISOString();
  await db.send(new PutCommand({ TableName: USER_TABLE, Item: { ...user.keys.user(3), id: 3, name: 'Admin', email: 'admin@example.com', role: 'admin', createdAt: at, updatedAt: at } }));
  await db.send(new PutCommand({ TableName: USER_TABLE, Item: { ...user.keys.email('admin@example.com'), userId: 3 } }));
  await db.send(new PutCommand({ TableName: USER_TABLE, Item: { pk: 'COUNTER', sk: 'USER', value: 3 } }));
  adminToken = await user.createSession(3);
  categoryId = await catalog.createCategory(3, { slug: 'aws-basic', category_name: 'AWS' });
});

test('カテゴリー: slugの重複、変更、削除', async () => {
  await assert.rejects(catalog.createCategory(3, { slug: 'AWS-basic', category_name: 'X' }), isKind('slug_conflict'));
  const id = await catalog.createCategory(3, { slug: 'temp', category_name: 'Temp', description: 'D' });
  await Promise.all([catalog.updateCategory(id, { category_name: 'New' }), catalog.updateCategory(id, { display_order: 5 })]);
  await catalog.updateCategory(id, { slug: 'temp2' });
  const found = (await catalog.getCategoriesWithCount()).find((category) => category.id === id);
  assert.deepEqual(found, { id, slug: 'temp2', category_name: 'New', description: 'D', display_order: 5, quiz_count: 0 });
  await assert.rejects(catalog.updateCategory(id, { slug: 'aws-basic' }), isKind('slug_conflict'));
  await catalog.deleteCategory(id);
  await assert.rejects(catalog.deleteCategory(id), isKind('category_not_found'));
  await assert.rejects(catalog.updateCategory(id, { category_name: 'X' }), isKind('category_not_found'));
});

test('タグ: 100問を超えて付いていても削除でき、クイズの表示から消える', async () => {
  const tag = await catalog.createTag({ slug: 'many', name: 'Many' });
  await assert.rejects(catalog.createTag({ slug: 'MANY', name: 'X' }), isKind('slug_conflict'));
  for (let i = 0; i < 105; i++) await quiz.createQuiz(1, { category_id: categoryId, slug: `many-${i}`, question: `Q${i}`, choices, tags: ['many'] });
  assert.equal((await catalog.getTagsWithCount()).find((candidate) => candidate.id === tag.id)?.quiz_count, 105);
  await catalog.updateTag(tag.id, { name: 'Renamed' });
  const [first] = await quiz.getCategoryQuizzes(categoryId);
  assert.equal(first?.tags[0]?.name, 'Renamed');
  assert.deepEqual(await catalog.deleteTag(tag.id), { detachedCount: 105 });
  assert.deepEqual((await quiz.getQuiz(first!.id)).tags, []);
  await assert.rejects(catalog.deleteTag(tag.id), isKind('tag_not_found'));
});

test('運営者が同時に登録しても、全部が登録され1日の上限に数えられる', async () => {
  const results = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => quiz.createQuiz(3, { category_id: categoryId, slug: `admin-${i}`, question: `A${i}`, choices })));
  assert.equal(count(results, (r) => r.status === 'fulfilled'), 8);
  const state = await quiz.getItem<{ recent: unknown[] }>(quiz.keys.agentState);
  assert.equal(state?.recent.length, 8);
});

test('ユーザー: 一覧、メールの変更と重複、削除', async () => {
  const [a, b] = await Promise.all([login('list-a'), login('list-b')]);
  assert.ok((await user.getUsers()).length >= 3);
  await assert.rejects(user.updateUser(a.id, { email: 'LIST-B@example.com' }), isStatus(409));
  const updated = await user.updateUser(a.id, { email: 'moved@example.com', role: 'editor' });
  assert.deepEqual([updated.email, updated.role, updated.name], ['moved@example.com', 'editor', a.name]);
  await user.updateUser(b.id, { email: 'list-a@example.com' });
  const token = await user.createSession(a.id);
  await Promise.all(Array.from({ length: 30 }, (_, i) => user.addAnswer(a.id, { quizId: i, categoryId: 1, isCorrect: true, answeredAt: '2026-12-01T00:00:00Z' })));
  await assert.rejects(user.deleteUser(a.id, a.id), isStatus(400));
  await user.deleteUser(a.id, 3);
  assert.equal(await user.findSessionUser(token), null);
  assert.deepEqual(await user.getAnswers(a.id), []);
  // ユーザーだけ消えて回答が残った状態からも、もう一度削除すれば消える
  await user.addAnswer(a.id, { quizId: 1, categoryId: 1, isCorrect: true, answeredAt: '2026-12-01T00:00:00Z' });
  await user.deleteUser(a.id, 3);
  assert.deepEqual(await user.getAnswers(a.id), []);
  await assert.rejects(user.deleteUser(a.id, 3), isStatus(404));
  assert.notEqual((await user.findOrCreateGoogleUser({ sub: 'list-a', email: 'moved@example.com' })).id, a.id);
});

test('決済: 完了、更新の課金、二重の通知、ページ分割、削除の禁止', async () => {
  const payer = await login('payer');
  assert.deepEqual(new Set(await Promise.all([payment.saveStripeCustomer(payer.id, 'cus_1'), payment.saveStripeCustomer(payer.id, 'cus_2')])).size, 1);
  const customer = (await user.getUser(payer.id)).stripeCustomerId!;
  assert.equal(await payment.addPayment({ userId: payer.id, stripeSessionId: 'cs_1', status: 'pending', amount: 0, currency: 'jpy' }), true);
  await assert.rejects(user.deleteUser(payer.id, 3), isStatus(409));
  await payment.processStripeEvent(event('checkout.session.completed', { id: 'cs_1', amount_total: 500, currency: 'jpy', payment_intent: 'pi_1' }));
  const paid = await payment.getPayment(payer.id, 'cs_1');
  assert.deepEqual([paid.status, paid.amount], ['completed', 500]);
  await assert.rejects(payment.getPayment(3, 'cs_1'), isStatus(404));
  const invoice = event('invoice.payment_succeeded', { id: 'in_1', billing_reason: 'subscription_cycle', customer, amount_paid: 500, currency: 'jpy' });
  await Promise.all([payment.processStripeEvent(invoice), payment.processStripeEvent(invoice)]);
  await payment.processStripeEvent(event('payment_intent.payment_failed', { id: 'pi_1' }));
  await payment.processStripeEvent(event('checkout.session.completed', { id: 'cs_unknown' }));
  const page = await payment.getPayments(payer.id, 1, 1);
  assert.deepEqual([page.payments.map((p) => p.stripeSessionId), page.pagination.total, page.pagination.totalPages], [['inv_in_1'], 2, 2]);
  assert.equal((await payment.getPayments(payer.id, 2, 1)).payments[0]?.status, 'failed');
});

test('決済の追加とユーザーの削除が同時でも、決済だけが残ることはない', async () => {
  for (let i = 0; i < 5; i++) {
    const target = await login(`race-${i}`);
    const [paid, deleted] = await Promise.allSettled([
      payment.addPayment({ userId: target.id, stripeSessionId: `race-${i}`, status: 'pending', amount: 0, currency: 'jpy' }),
      user.deleteUser(target.id, 3),
    ]);
    assert.notEqual(paid.status, deleted.status);
  }
});

const request = (path: string, init: RequestInit & { token?: string } = {}) => app.request(`/api${path}`, {
  ...init, headers: { 'content-type': 'application/json', ...(init.token ? { cookie: `session=${init.token}`, origin: 'https://site.example' } : {}), ...init.headers },
});

test('HTTP: 権限と入力の確認', async () => {
  const normal = await user.createSession((await login('normal')).id);
  const body = JSON.stringify({ slug: 'x', name: 'X' });
  for (const [path, method] of [['/quiz/tags', 'POST'], ['/quiz/categories', 'POST'], ['/quiz/1', 'PUT'], ['/quiz/1', 'DELETE'], ['/quiz/tags/1', 'DELETE'], ['/users', 'GET'], ['/users/3', 'DELETE']]) {
    assert.equal((await request(path!, { method, ...(method === 'GET' ? {} : { body }) })).status, 401, `${method} ${path}`);
    assert.equal((await request(path!, { method, token: normal, ...(method === 'GET' ? {} : { body }) })).status, 403, `${method} ${path}`);
  }
  assert.equal((await request('/quiz/categories', { method: 'POST', token: adminToken, body: JSON.stringify({ slug: { a: 1 } }) })).status, 400);
  assert.equal((await request('/users/3', { method: 'PATCH', token: adminToken, body: JSON.stringify({ role: 'root' }) })).status, 400);
  const me = await (await request('/auth/me', { token: adminToken })).json() as { role: string };
  assert.equal(me.role, 'admin');
});

test('HTTP: ログイン中の変更は、送信元が自分のサイトでなければ断る', async () => {
  const body = JSON.stringify({ slug: 'origin', name: 'Origin' });
  const send = (origin: string | undefined, method = 'POST', path = '/quiz/tags') => app.request(`/api${path}`, {
    method, ...(method === 'GET' ? {} : { body }),
    headers: { 'content-type': 'application/json', cookie: `session=${adminToken}`, ...(origin ? { origin } : {}) },
  });
  for (const origin of [undefined, 'null', 'https://evil.example', 'https://sub.site.example', 'http://site.example', 'https://site.example.evil.example']) {
    for (const [method, path] of [['POST', '/quiz/tags'], ['PATCH', '/users/3'], ['DELETE', '/quiz/1'], ['POST', '/auth/logout']]) {
      assert.equal((await send(origin, method, path)).status, 403, `${origin} ${method} ${path}`);
    }
    assert.equal((await send(origin, 'GET', '/auth/me')).status, 200);
  }
  assert.ok(await user.findSessionUser(adminToken));
  assert.equal((await send('https://site.example')).status, 201);
});

test('HTTP: 問題一覧を問題文とタグで絞り込める。タグの変更は、変更後のタグを返す', async () => {
  const tag = await catalog.createTag({ slug: 'filter', name: 'Filter' });
  const first = await quiz.createQuiz(3, { category_id: categoryId, slug: 'filter-1', question: 'Ｓ３の保存先', choices, tags: ['filter'] });
  const second = await quiz.createQuiz(3, { category_id: categoryId, slug: 'filter-2', question: 's3の保存先の料金', choices });
  const ids = async (query: string) => (await (await request(`/quiz/category/${categoryId}/quizzes?${query}`)).json() as { id: number }[]).map((row) => row.id);
  assert.deepEqual(await ids(`q=${encodeURIComponent('S3の保存先')}`), [first.id, second.id]);
  assert.deepEqual(await ids(`q=${encodeURIComponent('S3の保存先')}&tagSlug=FILTER`), [first.id]);
  assert.deepEqual(await ids('tagSlug=none'), []);
  const response = await request(`/quiz/tags/${tag.id}`, { method: 'PUT', token: adminToken, body: JSON.stringify({ name: 'Renamed' }) });
  assert.deepEqual(await response.json(), { id: tag.id, slug: 'filter', name: 'Renamed' });
});

test('HTTP: 復習ページ用に、番号で問題をまとめて引ける。100問を超えても返し、削除済みとない番号は返さない', async () => {
  const create = (slug: string) => quiz.createQuiz(3, { category_id: categoryId, slug, question: slug, choices });
  const kept = await create('ids-1');
  const deleted = await create('ids-2');
  const last = await create('ids-3');
  await quiz.deleteQuiz(deleted.id);
  const missing = Array.from({ length: 150 }, (_, i) => 900_000 + i);
  const response = await request(`/quiz/search?ids=${[last.id, ...missing, deleted.id, kept.id, kept.id].join(',')}`);
  assert.equal(response.status, 200);
  const category = (await quiz.getCategories()).find((row) => row.id === categoryId)!;
  assert.deepEqual(await response.json(), [kept, last].map(({ id, question }) => ({
    id, question, category_slug: category.slug, category_name: category.category_name,
  })));
  for (const query of ['q=', 'q=%20', `q=${'a'.repeat(101)}`, 'q=a&ids=1', '']) {
    assert.equal((await request(`/quiz/search?${query}`)).status, 400);
  }
  for (const ids of ['', 'a', '1,', '0', '1.5', Array(1001).fill(1).join(',')]) {
    assert.equal((await request(`/quiz/search?ids=${ids}`)).status, 400);
  }
});

test('運営者の登録記録が増えたら、24時間より古い分を消す', async () => {
  const old = Array.from({ length: 1000 }, (_, id) => ({ id, at: '2026-01-01T00:00:00.000Z' }));
  const { QUIZ_TABLE } = await import('@/lib/server/db');
  await db.send(new PutCommand({ TableName: QUIZ_TABLE, Item: { ...quiz.keys.agentState, version: 50, recent: old } }));
  await quiz.createQuiz(3, { category_id: categoryId, slug: 'compact', question: 'C', choices });
  assert.equal((await quiz.getItem<{ recent: unknown[] }>(quiz.keys.agentState))?.recent.length, 1);
});

test('HTTP: 今のAPIと同じ形で返す。履歴の同期、プロフィール、カテゴリー、大きすぎるクイズ', async () => {
  const me = await login('compat');
  const token = await user.createSession(me.id);
  const answers = [1, 2, 2].map((quizId) => ({ quizId, categoryId: 1, isCorrect: true, answeredAt: '2026-12-01T00:00:00Z' }));
  assert.deepEqual(await (await request('/quiz/history/sync', { method: 'POST', token, body: JSON.stringify({ answers: [...answers, { bad: 1 }] }) })).json(), { synced: 2 });
  assert.equal((await (await request('/quiz/history', { token })).json() as unknown[]).length, 2);
  const patched = await (await request('/auth/me', { method: 'PATCH', token, body: JSON.stringify({ name: 'New', role: 'admin' }) })).json() as { user: { name: string }; role: string };
  assert.deepEqual([patched.user.name, patched.role], ['New', 'user']);
  assert.equal((await request('/auth/me', { method: 'PATCH', token, body: JSON.stringify({ email: 'admin@example.com' }) })).status, 409);
  const category = await request('/quiz/categories', { method: 'POST', token: adminToken, body: JSON.stringify({ slug: 'compat', category_name: 'Compat' }) });
  assert.equal(category.status, 201);
  assert.equal((await category.json() as { quiz_count: number }).quiz_count, 0);
  for (const path of ['/quiz/categories', '/quiz/tags', `/quiz/category/${categoryId}/quizzes`]) assert.ok(Array.isArray(await (await request(path)).json()), path);
  const huge = { category_id: categoryId, slug: 'huge', question: 'x'.repeat(300_001), choices };
  assert.equal((await request('/quiz', { method: 'POST', token: adminToken, body: JSON.stringify(huge) })).status, 400);
});

test('HTTP: エージェント用の一覧は、続きを重複も漏れもなく返す', async () => {
  const ids: number[] = [];
  let cursor: string | null = null;
  do {
    const response = await request(`/agent/quizzes?category=aws-basic&limit=50${cursor ? `&cursor=${cursor}` : ''}`, { headers: { authorization: `Bearer ${agentToken}` } });
    assert.equal(response.status, 200);
    const page = await response.json() as { quizzes: { id: number; correct_choice_ids: number[] }[]; next_cursor: string | null };
    ids.push(...page.quizzes.map((q) => q.id));
    assert.ok(page.quizzes.every((q) => q.correct_choice_ids.length === 1));
    cursor = page.next_cursor;
  } while (cursor);
  assert.deepEqual(ids, (await quiz.getCategoryQuizzes(categoryId)).map((q) => q.id));
});

test('エージェント用の一覧は、読んでいる間に問題が消えても打ち切らない', async () => {
  const { QUIZ_TABLE } = await import('@/lib/server/db');
  const gapCategory = await (await import('@/lib/server/catalog')).createCategory(3, { slug: 'gap', category_name: 'Gap' });
  const ids: number[] = [];
  for (const slug of ['gap-1', 'gap-2']) ids.push((await quiz.createQuiz(1, { category_id: gapCategory, slug, question: slug, choices })).id);
  await db.send(new DeleteCommand({ TableName: QUIZ_TABLE, Key: quiz.keys.quiz(ids[0]!) }));
  assert.deepEqual(await quiz.listAgentQuizzes(gapCategory, 0, 1), { quizzes: [], nextAfterId: ids[0] });
  assert.deepEqual((await quiz.listAgentQuizzes(gapCategory, ids[0]!, 1)).quizzes.map((q) => q.id), [ids[1]]);
  assert.equal((await request('/agent/quizzes?category=gap')).headers.get('www-authenticate'), 'Bearer');
});

test('HTTP: Googleログインの開始と、stateが合わないコールバック', async () => {
  const start = await request('/auth/google');
  const location = new URL(start.headers.get('location')!);
  assert.equal(location.searchParams.get('redirect_uri'), 'https://site.example/api/auth/google/callback');
  const cookie = start.headers.get('set-cookie')!;
  assert.match(cookie, /HttpOnly/); assert.match(cookie, /Secure/); assert.match(cookie, /SameSite=Lax/);
  const callback = await request('/auth/google/callback?code=x&state=wrong', { headers: { cookie: 'google_oauth_state=right' } });
  assert.equal(callback.headers.get('location'), '/login?error=google');
  assert.doesNotMatch(callback.headers.get('set-cookie') ?? '', /session=/);
});

test('HTTP: Stripeの署名が正しいときだけ処理する', async () => {
  const payload = JSON.stringify(event('checkout.session.expired', { id: 'cs_none' }));
  const signature = new Stripe('sk_test_dummy').webhooks.generateTestHeaderString({ payload, secret: 'whsec_dummy' });
  assert.equal((await request('/webhook/stripe', { method: 'POST', body: payload, headers: { 'stripe-signature': signature } })).status, 200);
  assert.equal((await request('/webhook/stripe', { method: 'POST', body: `${payload} `, headers: { 'stripe-signature': signature } })).status, 400);
});

test('HTTP: 決済の申し込みは、受付中のときだけ始められる', async (t) => {
  // アプリのコードは CommonJS として動くので、同じ方の stripe を読んで差し替える
  const AppStripe = createRequire(import.meta.url)('stripe') as typeof Stripe;
  const stripe = new AppStripe('sk_test_dummy');
  const proto = <T extends object>(resource: T): T => Object.getPrototypeOf(resource);
  let customers = 0;
  const createCustomer = mock.method(proto(stripe.customers), 'create', async () => ({ id: `cus_checkout_${++customers}` }) as never);
  const createSession = mock.method(proto(stripe.checkout.sessions), 'create', async () => ({ id: `cs_checkout_${createSession.mock.callCount()}`, url: 'https://checkout.example' }) as never);
  const createPortal = mock.method(proto(stripe.billingPortal.sessions), 'create', async () => ({ url: 'https://portal.example' }) as never);
  t.after(() => {
    mock.restoreAll();
    for (const name of ['STRIPE_CHECKOUT_ENABLED', 'STRIPE_PRO_MONTHLY_PRICE_ID']) delete process.env[name];
  });
  const buyer = await login('buyer');
  const token = await user.createSession(buyer.id);
  const subscribe = (body: string, sender?: string) => request('/payment/subscription', { method: 'POST', body, token: sender });
  const monthly = JSON.stringify({ plan: 'pro_monthly' });

  // 受付停止中。admin も申し込めず、Stripe を呼ばない
  assert.deepEqual(await (await request('/payment/config')).json(), { checkoutEnabled: false, plans: { pro_monthly: false, pro_yearly: false } });
  assert.equal((await subscribe(monthly)).status, 401);
  for (const sender of [token, adminToken]) assert.equal((await subscribe(monthly, sender)).status, 503);
  assert.equal((await subscribe('{}', token)).status, 503);
  assert.equal((await request('/payment/portal', { method: 'POST' })).status, 401);
  assert.equal((await request('/payment/portal', { method: 'POST', token })).status, 400);
  assert.equal(createCustomer.mock.callCount() + createSession.mock.callCount() + createPortal.mock.callCount(), 0);
  assert.equal((await payment.getPayments(buyer.id, 1, 10)).pagination.total, 0);

  process.env.STRIPE_CHECKOUT_ENABLED = 'true';
  assert.equal((await subscribe(monthly, token)).status, 503); // Price ID が未設定
  process.env.STRIPE_PRO_MONTHLY_PRICE_ID = 'price_monthly';
  assert.deepEqual(await (await request('/payment/config')).json(), { checkoutEnabled: true, plans: { pro_monthly: true, pro_yearly: false } });
  for (const body of ['', 'null', '{"plan":"x"}', '{"priceId":"price_monthly"}']) assert.equal((await subscribe(body, token)).status, 400, body);

  // 同時に申し込んでも、保存された1つの顧客だけを使う
  const responses = await Promise.all([subscribe(monthly, token), subscribe(monthly, token)]);
  assert.deepEqual(responses.map((response) => response.status), [200, 200]);
  const saved = (await user.getUser(buyer.id)).stripeCustomerId;
  for (const call of createSession.mock.calls) {
    const options = call.arguments[0] as Stripe.Checkout.SessionCreateParams;
    assert.deepEqual([options.customer, options.line_items, options.cancel_url], [saved, [{ price: 'price_monthly', quantity: 1 }], 'https://site.example/payment/cancel']);
  }
  const { payments } = await payment.getPayments(buyer.id, 1, 10);
  assert.deepEqual(payments.map(({ status, description }) => [status, description]), [['pending', 'subscription'], ['pending', 'subscription']]);

  // 受付を止めても、管理ポータルは使える
  delete process.env.STRIPE_CHECKOUT_ENABLED;
  assert.deepEqual(await (await request('/payment/portal', { method: 'POST', token })).json(), { url: 'https://portal.example' });
});

test('HTTP: エージェント登録の認証と、1分10回の制限', async () => {
  const body = JSON.stringify({ category: 'aws-basic', quizzes: [{ slug: 'http-agent', question: 'Agent?', explanation: 'E', tags: [], choices: [{ text: 'A', is_correct: true }, { text: 'B', is_correct: false }] }] });
  const send = (token: string) => request('/agent/quizzes', { method: 'POST', body, headers: { authorization: `Bearer ${token}` } });
  assert.equal((await send('wrong')).status, 401);
  const post = async (quizzes: object[]) => {
    const response = await request('/agent/quizzes', { method: 'POST', body: JSON.stringify({ category: 'aws-basic', quizzes }), headers: { authorization: `Bearer ${agentToken}` } });
    return [response.status, await response.json()] as const;
  };
  const [item] = JSON.parse(body).quizzes;
  // pnpm quiz:add と同じ判定で、応答の形を確かめる
  const shape = { ...item, slug: 'shape', question: 'Shape?' };
  const created = await post([shape]);
  assert.deepEqual([created[0], classifyResponse(...created)], [201, 'success']);
  const again = await post([shape]);
  assert.deepEqual([again[0], classifyResponse(...again)], [200, 'success']);
  const conflict = await post([{ ...shape, question: 'Other?' }]) as unknown as [number, { error: string }];
  assert.deepEqual([conflict[0], conflict[1].error], [409, 'slug_conflict']);
  const unknownTag = await post([{ ...shape, slug: 'shape-2', question: 'Tag?', tags: ['no-such-tag'] }]) as unknown as [number, { error: string; errors: unknown[] }];
  assert.deepEqual([unknownTag[0], unknownTag[1].error, unknownTag[1].errors.length], [400, 'validation_failed', 1]);
  const tooMany = await post(Array.from({ length: 31 }, (_, i) => ({ ...shape, slug: `many-${i}`, question: `Many ${i}` }))) as unknown as [number, { error: string }];
  assert.deepEqual([tooMany[0], tooMany[1].error], [400, 'validation_failed']);
  // 1分の境目をまたぐと数え直しになるので、2分に収まる21回を送り、制限が一度は出ることを確かめる
  const statuses = [];
  for (let i = 0; i < 21; i++) statuses.push((await send(agentToken)).status);
  assert.equal(statuses[0], 201);
  assert.ok(statuses.slice(1).every((status) => status === 200 || status === 429));
  assert.ok(statuses.includes(429));
});
