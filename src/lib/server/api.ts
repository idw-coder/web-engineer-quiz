import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import { validator } from 'hono/validator';
import Stripe from 'stripe';

import { verifyAgentAuthorization } from './agentAuth';
import { AGENT_CREATE_ALLOWED_CATEGORIES, AGENT_QUIZ_CREATE_MAX_BODY_BYTES, isAgentCreateCategoryAllowed, validateAgentQuizCreateBody } from './agentQuizCreateRules';
import { encodeAgentQuizCursor, parseAgentQuizListQuery } from './agentQuizQuery';
import { readJsonBodyWithLimit } from './agentRequestBody';
import { createCategory, createTag, deleteCategory, deleteTag, getCategoriesWithCount, getCategoryWithCount, getTagsWithCount, updateCategory, updateTag } from './catalog';
import { consumeRate, isThrottled } from './db';
import { getFrontendUrl } from './frontendUrl';
import { fetchGoogleProfile, getGoogleUrl } from './google';
import { createCheckout, createPortal, getPayment, getPaymentConfig, getPayments, processStripeEvent } from './payment';
import { AGENT_AUTHOR_ID, type QuizInput, QuizError, createAgentQuizzes, createQuiz, deleteQuiz, getCategories, getCategoryQuizzes, getQuiz, getQuizzesByIds, listAgentQuizzes, updateQuiz } from './quiz';
import { MAX_SEARCH_LENGTH, searchQuizzes } from './search';
import { type Answer, type User, SESSION_SECONDS, UserError, addAnswer, createSession, deleteSession, deleteUser, findOrCreateGoogleUser, findSessionUser, getAnswers, getUser, getUsers, syncAnswers, updateUser } from './user';

type LoginUser = NonNullable<Awaited<ReturnType<typeof findSessionUser>>>;
type Env = { Variables: { user: LoginUser } };

const ROLES = ['user', 'editor', 'admin'];
/** ログインと権限を確かめる。権限は毎回DBから読むので、変更は次のリクエストから効く */
const require = (minimum: 'user' | 'editor' | 'admin') => createMiddleware<Env>(async (c, next) => {
  const user = await findSessionUser(getCookie(c, 'session') ?? '');
  if (!user) return c.json({ error: 'ログインしていません' }, 401);
  if (ROLES.indexOf(user.role) < ROLES.indexOf(minimum)) return c.json({ error: 'Forbidden' }, 403);
  c.set('user', user);
  await next();
});

/**
 * 別のサイトから勝手に操作を送られないよう、ログインの Cookie が付いた変更は、送信元が自分のサイトのときだけ通す。
 * ブラウザは変更のリクエストに必ず Origin を付ける。Cookie を使わない Stripe とエージェントは対象外
 */
const checkOrigin = createMiddleware(async (c, next) => {
  if (!['GET', 'HEAD'].includes(c.req.method) && getCookie(c, 'session')) {
    const frontendUrl = getFrontendUrl();
    if (!frontendUrl || c.req.header('origin') !== new URL(frontendUrl).origin) return c.json({ error: 'Invalid origin' }, 403);
  }
  await next();
});

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
/** 指定した項目が、あれば文字列（number の指定なら数値）であることを確かめ、その項目だけを取り出す */
const fields = <T extends Record<string, 'string' | 'number'>>(shape: T) => validator('json', (value, c) => {
  if (!isObject(value)) return c.json({ error: 'Invalid body' }, 400);
  const picked: Record<string, unknown> = {};
  for (const [name, type] of Object.entries(shape)) {
    if (value[name] == null) continue;
    if (typeof value[name] !== type) return c.json({ error: `Invalid ${name}` }, 400);
    picked[name] = value[name];
  }
  return picked as { [K in keyof T]?: T[K] extends 'number' ? number : string };
});

function parseAnswer(value: unknown): Answer | null {
  if (!isObject(value) || !Number.isInteger(value.quizId) || !Number.isInteger(value.categoryId) || typeof value.isCorrect !== 'boolean'
    || typeof value.answeredAt !== 'string' || Number.isNaN(Date.parse(value.answeredAt))) {
    return null;
  }
  const { quizId, categoryId, isCorrect, answeredAt } = value;
  return { quizId, categoryId, isCorrect, answeredAt } as Answer;
}
const answerBody = validator('json', (value, c) => parseAnswer(value) ?? c.json({ error: 'Invalid answer' }, 400));
/** 不正な行は飛ばし、残りを同期する（今の動作と同じ） */
const syncBody = validator('json', (value) => ({
  answers: (isObject(value) && Array.isArray(value.answers) ? value.answers : []).map(parseAnswer).filter((answer) => answer !== null),
}));

function parseQuiz(value: unknown): Partial<QuizInput> | null {
  if (!isObject(value)) return null;
  const { category_id, slug, question, explanation, choices, tags } = value;
  const ok = (category_id === undefined || Number.isInteger(category_id))
    && [slug, question].every((text) => text === undefined || (typeof text === 'string' && text !== ''))
    && (explanation == null || typeof explanation === 'string')
    && (choices === undefined || (Array.isArray(choices) && choices.length > 0 && choices.every((choice) => isObject(choice)
      && typeof choice.choice_text === 'string' && typeof choice.is_correct === 'boolean'
      && (choice.display_order === undefined || typeof choice.display_order === 'number'))))
    && (tags === undefined || (Array.isArray(tags) && tags.every((tag) => typeof tag === 'string')));
  // DynamoDB の1行の上限（400KB）を超えると保存できないので、先に断る
  return ok && Buffer.byteLength(JSON.stringify(value)) <= 300_000 ? { category_id, slug, question, explanation, choices, tags } as Partial<QuizInput> : null;
}
const quizPatch = validator('json', (value, c) => parseQuiz(value) ?? c.json({ error: 'Invalid quiz' }, 400));
const quizBody = validator('json', (value, c) => {
  const quiz = parseQuiz(value);
  if (!quiz?.category_id || !quiz.slug || !quiz.question || !quiz.choices) return c.json({ error: 'Invalid quiz' }, 400);
  return quiz as QuizInput;
});

const id = (value: string) => Number(value);
const toPublicUser = ({ id, name, email, role, googleId, stripeCustomerId, createdAt, updatedAt }: User) =>
  ({ id: String(id), name, email, role, googleId, stripeCustomerId, createdAt, updatedAt });
const isHttps = () => getFrontendUrl()?.startsWith('https:') ?? false;
const STATE_COOKIE = 'google_oauth_state';
const STATE_PATH = '/api/auth/google';

const auth = new Hono<Env>()
  .get('/google', (c) => {
    const state = randomUUID();
    const url = getGoogleUrl(state);
    setCookie(c, STATE_COOKIE, state, { httpOnly: true, sameSite: 'Lax', secure: isHttps(), path: STATE_PATH, maxAge: 600 });
    return c.redirect(url);
  })
  .get('/google/callback', async (c) => {
    const { code, state } = c.req.query();
    const expected = getCookie(c, STATE_COOKIE);
    deleteCookie(c, STATE_COOKIE, { path: STATE_PATH });
    try {
      if (!code || !state || !expected || state !== expected) throw new UserError('Invalid state');
      const user = await findOrCreateGoogleUser(await fetchGoogleProfile(code));
      setCookie(c, 'session', await createSession(user.id), {
        httpOnly: true, sameSite: 'Lax', secure: isHttps(), path: '/', maxAge: SESSION_SECONDS,
      });
      return c.redirect(new URL('/auth/callback', getFrontendUrl()).toString());
    } catch (error) {
      // 応答の中身には認可コードやトークンが入りうるので、ログには種類だけを出す
      console.error('Google login failed.', error instanceof Error ? error.name : typeof error);
      return c.redirect('/login?error=google');
    }
  })
  .get('/me', require('user'), async (c) => {
    const user = await getUser(c.get('user').userId);
    return c.json({ user: toPublicUser(user), role: user.role });
  })
  .patch('/me', require('user'), fields({ name: 'string', email: 'string' }), async (c) => {
    const { name, email } = c.req.valid('json');
    if (name?.trim() === '' || email?.trim() === '') return c.json({ error: '名前とメールアドレスは空にできません' }, 400);
    const user = await updateUser(c.get('user').userId, { name: name?.trim(), email: email?.trim() });
    return c.json({ user: toPublicUser(user), role: user.role });
  })
  .post('/logout', async (c) => {
    const token = getCookie(c, 'session');
    if (token) await deleteSession(token).catch((error: unknown) => console.error('Failed to delete session.', error));
    deleteCookie(c, 'session', { path: '/' });
    return c.json({ message: 'Logged out' });
  });

/** 誰でも呼べるので、1回で読む数を抑える。復習の対象は多くても全問題数なので、それより多めにしてある */
const MAX_SEARCH_IDS = 1000;

const quiz = new Hono<Env>()
  .get('/categories', async (c) => c.json(await getCategoriesWithCount()))
  .post('/categories', require('editor'), fields({ slug: 'string', category_name: 'string', description: 'string', thumbnail_path: 'string', display_order: 'number' }), async (c) =>
    c.json(await getCategoryWithCount(await createCategory(c.get('user').userId, c.req.valid('json'))), 201))
  .put('/categories/:id{[0-9]+}', require('editor'), fields({ slug: 'string', category_name: 'string', description: 'string', thumbnail_path: 'string', display_order: 'number' }), async (c) => {
    await updateCategory(id(c.req.param('id')), c.req.valid('json'));
    return c.json(await getCategoryWithCount(id(c.req.param('id'))));
  })
  .delete('/categories/:id{[0-9]+}', require('editor'), async (c) => {
    await deleteCategory(id(c.req.param('id')));
    return c.json({ message: 'Category deleted' });
  })
  .get('/tags', async (c) => c.json(await getTagsWithCount()))
  .post('/tags', require('editor'), fields({ slug: 'string', name: 'string' }), async (c) => c.json(await createTag(c.req.valid('json')), 201))
  .put('/tags/:id{[0-9]+}', require('editor'), fields({ slug: 'string', name: 'string' }), async (c) => {
    return c.json(await updateTag(id(c.req.param('id')), c.req.valid('json')));
  })
  .delete('/tags/:id{[0-9]+}', require('editor'), async (c) => c.json(await deleteTag(id(c.req.param('id')))))
  .get('/category/:id{[0-9]+}/quizzes', async (c) => c.json(await getCategoryQuizzes(id(c.req.param('id')), c.req.query())))
  .get('/search', async (c) => {
    const q = c.req.query('q')?.trim();
    if (q !== undefined) {
      if (c.req.query('ids') !== undefined || q === '' || q.length > MAX_SEARCH_LENGTH) return c.json({ error: 'Invalid q' }, 400);
      return c.json(await searchQuizzes(q));
    }
    const ids = (c.req.query('ids') ?? '').split(',');
    if (ids.length > MAX_SEARCH_IDS || ids.some((value) => !/^[1-9][0-9]{0,9}$/.test(value))) return c.json({ error: 'Invalid ids' }, 400);
    return c.json(await getQuizzesByIds(ids.map(Number)));
  })
  .get('/history', require('user'), async (c) => c.json(await getAnswers(c.get('user').userId)))
  .post('/history', require('user'), answerBody, async (c) => {
    const added = await addAnswer(c.get('user').userId, c.req.valid('json'));
    return added ? c.json({ message: 'created' }, 201) : c.json({ message: 'already exists' }, 200);
  })
  .post('/history/sync', require('user'), syncBody, async (c) => c.json({ synced: await syncAnswers(c.get('user').userId, c.req.valid('json').answers) }))
  .post('/', require('editor'), quizBody, async (c) => c.json(await createQuiz(c.get('user').userId, c.req.valid('json')), 201))
  .get('/:id{[0-9]+}', async (c) => c.json(await getQuiz(id(c.req.param('id')))))
  .put('/:id{[0-9]+}', require('editor'), quizPatch, async (c) => c.json(await updateQuiz(id(c.req.param('id')), c.req.valid('json'))))
  .delete('/:id{[0-9]+}', require('editor'), async (c) => {
    await deleteQuiz(id(c.req.param('id')));
    return c.json({ message: 'Quiz deleted' });
  });

const users = new Hono<Env>()
  .use(require('admin'))
  .get('/', async (c) => c.json({ users: (await getUsers()).map(toPublicUser) }))
  .patch('/:id{[0-9]+}', fields({ name: 'string', email: 'string', role: 'string' }), async (c) => {
    const { name, email, role } = c.req.valid('json');
    if (role && !ROLES.includes(role)) return c.json({ error: 'Invalid role' }, 400);
    return c.json(toPublicUser(await updateUser(id(c.req.param('id')), { name: name?.trim(), email: email?.trim(), role })));
  })
  .delete('/:id{[0-9]+}', async (c) => {
    await deleteUser(id(c.req.param('id')), c.get('user').userId);
    return c.json({ message: 'User deleted' });
  });

const payment = new Hono<Env>()
  .get('/config', (c) => c.json(getPaymentConfig()))
  .use(require('user'))
  .post('/subscription', async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    return c.json(await createCheckout(c.get('user').userId, isObject(body) ? body.plan : undefined));
  })
  .post('/portal', async (c) => c.json(await createPortal(c.get('user').userId)))
  .get('/history', async (c) => {
    const page = Math.max(1, Number.parseInt(c.req.query('page') ?? '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(c.req.query('limit') ?? '20', 10) || 20));
    return c.json(await getPayments(c.get('user').userId, page, limit));
  })
  .get('/status/:sessionId', async (c) => c.json({ payment: await getPayment(c.get('user').userId, c.req.param('sessionId')) }));

const machine = new Hono()
  .post('/webhook/stripe', async (c) => {
    const { STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET } = process.env;
    const signature = c.req.header('stripe-signature');
    if (!STRIPE_SECRET_KEY || !STRIPE_WEBHOOK_SECRET || !signature) return c.json({ error: 'Webhook署名の検証に失敗しました' }, 400);
    let event: Stripe.Event;
    try {
      event = new Stripe(STRIPE_SECRET_KEY).webhooks.constructEvent(await c.req.text(), signature, STRIPE_WEBHOOK_SECRET);
    } catch {
      return c.json({ error: 'Webhook署名の検証に失敗しました' }, 400);
    }
    // 保存の失敗は onError で500になり、Stripeが再送する
    await processStripeEvent(event);
    return c.json({ received: true });
  })
  .get('/agent/quizzes', async (c) => {
    c.header('Cache-Control', 'no-store');
    const authorized = verifyAgentAuthorization(c.req.header('authorization'), process.env.QUIZ_AGENT_TOKEN_SHA256);
    if (!authorized.ok) return authorized.status === 404 ? c.json({ error: 'Not found' }, 404) : c.json({ error: 'Unauthorized' }, 401, { 'WWW-Authenticate': 'Bearer' });
    if (!(await consumeRate('agent-list', 60))) return c.json({ error: 'Too many requests' }, 429, { 'Retry-After': '60' });
    const query = parseAgentQuizListQuery(new URL(c.req.url).searchParams);
    if (!query.ok) return c.json({ error: query.error }, 400);
    const { categorySlug, limit, cursor } = query.value;
    const category = (await getCategories()).find((candidate) => candidate.slug.toLowerCase() === categorySlug.toLowerCase());
    if (!category) return c.json({ error: 'Category not found' }, 404);
    if (cursor && cursor.categoryId !== category.id) return c.json({ error: 'Invalid cursor' }, 400);
    const { quizzes, nextAfterId } = await listAgentQuizzes(category.id, cursor?.afterId ?? 0, limit);
    return c.json({
      category: { id: category.id, slug: category.slug, name: category.category_name }, quizzes,
      next_cursor: nextAfterId === null ? null : encodeAgentQuizCursor({ categoryId: category.id, afterId: nextAfterId }),
    });
  })
  .post('/agent/quizzes', async (c) => {
    c.header('Cache-Control', 'no-store');
    const authorized = verifyAgentAuthorization(c.req.header('authorization'), process.env.QUIZ_AGENT_TOKEN_SHA256);
    if (!authorized.ok) return authorized.status === 404 ? c.json({ error: 'Not found' }, 404) : c.json({ error: 'Unauthorized' }, 401, { 'WWW-Authenticate': 'Bearer' });
    if (!(await consumeRate('agent-create', 10))) return c.json({ error: 'Too many requests' }, 429, { 'Retry-After': '60' });
    const body = await readJsonBodyWithLimit(c.req.raw, AGENT_QUIZ_CREATE_MAX_BODY_BYTES);
    if (!body.ok) return c.json({ error: body.error }, body.status);
    const validation = validateAgentQuizCreateBody(body.value);
    if (!validation.ok) return c.json({ error: 'validation_failed', errors: validation.errors }, 400);
    if (!isAgentCreateCategoryAllowed(validation.value.category)) return c.json({ error: 'category_not_allowed', allowed_categories: AGENT_CREATE_ALLOWED_CATEGORIES }, 403);
    // 登録者が有効な admin かの確認は createAgentQuizzes の呼び出し前に行う
    const author = await getUser(AGENT_AUTHOR_ID).catch(() => null);
    if (author?.role !== 'admin') throw new Error('Agent author is not an active admin');
    const { kind, ...detail } = await createAgentQuizzes(validation.value);
    const status = { created: 201, already_created: 200, category_not_found: 404, unknown_tags: 400, slug_conflict: 409, duplicate_question: 409, daily_limit_exceeded: 429 } as const;
    console.info(JSON.stringify({ event: 'agent_quiz_create', result: kind, count: validation.value.quizzes.length }));
    if (kind === 'created' || kind === 'already_created') return c.json({ status: kind, ...detail }, status[kind]);
    return c.json({ error: kind === 'unknown_tags' ? 'validation_failed' : kind, ...detail }, status[kind]);
  });

const QUIZ_STATUS = { not_found: 404, category_not_found: 404, tag_not_found: 400, invalid: 400, slug_conflict: 409, busy: 503 } as const;

export const app = new Hono()
  .basePath('/api')
  .use(checkOrigin)
  .route('/auth', auth)
  .route('/quiz', quiz)
  .route('/users', users)
  .route('/payment', payment)
  .route('/', machine);

app.onError((error, c) => {
  if (error instanceof QuizError) return c.json({ error: error.message }, QUIZ_STATUS[error.kind]);
  if (error instanceof UserError) return c.json({ error: error.message }, error.status);
  console.error(error);
  if (isThrottled(error)) return c.json({ error: 'busy' }, 503);
  return c.json({ error: 'Internal Server Error' }, 500);
});
