import { PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import Stripe from 'stripe';

import { TransactFailed, USER_TABLE, backoff, db, queryAll, transact } from './db';
import { getFrontendUrl } from './frontendUrl';
import { NOT_EXISTS, type User, UserError, findByReservation, getItem, getUser, keys } from './user';

export interface Payment {
  id: string; userId: number; stripeSessionId: string; stripePaymentIntentId?: string; status: string;
  amount: number; currency: string; description?: string; createdAt: string; updatedAt: string;
}

export const paymentKey = (stripeSessionId: string) => ({ pk: `PAYMENT#${stripeSessionId}`, sk: 'PAYMENT' });
export const historyKey = (payment: Pick<Payment, 'userId' | 'createdAt' | 'stripeSessionId'>) => ({ pk: `USERPAYMENT#${payment.userId}`, sk: `${payment.createdAt}#${payment.stripeSessionId}` });
export const intentKey = (intentId: string) => ({ pk: `INTENT#${intentId}`, sk: 'INTENT' });

/**
 * 決済を1件追加する。同じ stripeSessionId があれば何もしない（false）。
 * 決済の本体、ユーザー別の履歴、「決済あり」の印を同時に書くので、決済のあるユーザーは削除できなくなる
 */
export async function addPayment(input: Omit<Payment, 'id' | 'createdAt' | 'updatedAt'>): Promise<boolean> {
  const now = new Date().toISOString();
  const payment: Payment = { ...input, id: input.stripeSessionId, createdAt: now, updatedAt: now };
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await transact([
        { label: 'payment', op: { Put: { TableName: USER_TABLE, Item: { ...paymentKey(payment.stripeSessionId), ...payment }, ConditionExpression: NOT_EXISTS } } },
        { label: 'history', op: { Put: { TableName: USER_TABLE, Item: { ...historyKey(payment), stripeSessionId: payment.stripeSessionId } } } },
        { label: 'user', op: { Update: {
          TableName: USER_TABLE, Key: keys.user(payment.userId), UpdateExpression: 'SET hasPayments = :true',
          ConditionExpression: 'attribute_exists(pk) AND attribute_not_exists(deletedAt)', ExpressionAttributeValues: { ':true': true },
        } } },
        ...(payment.stripePaymentIntentId ? [{ label: 'intent', op: { Put: {
          TableName: USER_TABLE, Item: { ...intentKey(payment.stripePaymentIntentId), stripeSessionId: payment.stripeSessionId },
        } } }] : []),
      ]);
      return true;
    } catch (error) {
      if (!(error instanceof TransactFailed)) throw error;
      if (error.failed.includes('payment')) return false;
      if (error.failed.includes('user')) throw new UserError('ユーザーが見つかりません', 404);
      await backoff(attempt);
    }
  }
  throw new UserError('Busy', 503);
}

/** 決済がなければ何もしない（今の UPDATE が0行のときと同じ） */
async function updatePayment(stripeSessionId: string, values: Partial<Pick<Payment, 'status' | 'amount' | 'currency' | 'stripePaymentIntentId'>>): Promise<void> {
  const entries = Object.entries({ ...values, updatedAt: new Date().toISOString() }).filter(([, value]) => value !== undefined);
  if (values.stripePaymentIntentId) {
    await db.send(new PutCommand({ TableName: USER_TABLE, Item: { ...intentKey(values.stripePaymentIntentId), stripeSessionId } }));
  }
  try {
    await db.send(new UpdateCommand({
      TableName: USER_TABLE, Key: paymentKey(stripeSessionId),
      UpdateExpression: `SET ${entries.map(([name]) => `#${name} = :${name}`).join(', ')}`,
      ConditionExpression: 'attribute_exists(pk)',
      ExpressionAttributeNames: Object.fromEntries(entries.map(([name]) => [`#${name}`, name])),
      ExpressionAttributeValues: Object.fromEntries(entries.map(([name, value]) => [`:${name}`, value])),
    }));
  } catch (error) {
    if (!(error instanceof ConditionalCheckFailedException)) throw error;
  }
}

/** Stripeの顧客IDを保存する。同時に2つ作られたら、先に保存された方を返す */
export async function saveStripeCustomer(userId: number, customerId: string): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await transact([
        { label: 'user', op: { Update: {
          TableName: USER_TABLE, Key: keys.user(userId), UpdateExpression: 'SET stripeCustomerId = :id, updatedAt = :now',
          ConditionExpression: 'attribute_exists(pk) AND attribute_not_exists(stripeCustomerId) AND attribute_not_exists(deletedAt)',
          ExpressionAttributeValues: { ':id': customerId, ':now': new Date().toISOString() },
        } } },
        { label: 'stripe', op: { Put: { TableName: USER_TABLE, Item: { ...keys.stripe(customerId), userId }, ConditionExpression: NOT_EXISTS } } },
      ]);
      return customerId;
    } catch (error) {
      if (!(error instanceof TransactFailed)) throw error;
      const saved = (await getUser(userId)).stripeCustomerId;
      if (saved) return saved;
      if (!error.retryable) throw error;
      await backoff(attempt);
    }
  }
  throw new UserError('Busy', 503);
}

export async function getPayment(userId: number, stripeSessionId: string): Promise<Payment> {
  const payment = await getItem<Payment>(paymentKey(stripeSessionId));
  if (!payment || payment.userId !== userId) throw new UserError('決済情報が見つかりません', 404);
  return payment;
}

export async function getPayments(userId: number, page: number, limit: number) {
  const rows = await queryAll<{ stripeSessionId: string }>({
    TableName: USER_TABLE, ScanIndexForward: false, ConsistentRead: true,
    KeyConditionExpression: 'pk = :pk', ExpressionAttributeValues: { ':pk': `USERPAYMENT#${userId}` },
  });
  const selected = rows.slice((page - 1) * limit, page * limit);
  const payments = await Promise.all(selected.map((row) => getItem<Payment>(paymentKey(row.stripeSessionId))));
  return {
    payments: payments.filter((payment) => payment !== undefined),
    pagination: { page, limit, total: rows.length, totalPages: Math.ceil(rows.length / limit) },
  };
}

/** 署名を検証したあとのイベントを処理する。同じイベントが2回届いても結果は変わらない */
export async function processStripeEvent(event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object;
      return updatePayment(session.id, {
        status: 'completed', amount: session.amount_total ?? 0, currency: session.currency ?? 'jpy',
        stripePaymentIntentId: typeof session.payment_intent === 'string' ? session.payment_intent : undefined,
      });
    }
    case 'checkout.session.expired':
      return updatePayment(event.data.object.id, { status: 'expired' });
    case 'payment_intent.payment_failed': {
      const intent = await getItem<{ stripeSessionId: string }>(intentKey(event.data.object.id));
      return intent ? updatePayment(intent.stripeSessionId, { status: 'failed' }) : undefined;
    }
    case 'invoice.payment_succeeded': {
      const invoice = event.data.object as Stripe.Invoice & { payment_intent?: unknown };
      if (invoice.billing_reason === 'subscription_create' || typeof invoice.customer !== 'string') return;
      const user: User | undefined = await findByReservation(keys.stripe(invoice.customer));
      if (!user || user.deletedAt) return;
      await addPayment({
        userId: user.id, stripeSessionId: `inv_${invoice.id}`, status: 'completed',
        amount: invoice.amount_paid ?? 0, currency: invoice.currency ?? 'jpy', description: 'subscription_renewal',
        ...(typeof invoice.payment_intent === 'string' ? { stripePaymentIntentId: invoice.payment_intent } : {}),
      });
      return;
    }
    default:
  }
}

// 画面からは Price ID ではなくプラン名を受け取る。Price ID を受け取ると、同じ Stripe アカウントの別の価格で加入できてしまうため
const PLAN_PRICE_ENV = { pro_monthly: 'STRIPE_PRO_MONTHLY_PRICE_ID', pro_yearly: 'STRIPE_PRO_YEARLY_PRICE_ID' } as const;
type Plan = keyof typeof PLAN_PRICE_ENV;
const isPlan = (value: unknown): value is Plan => typeof value === 'string' && Object.hasOwn(PLAN_PRICE_ENV, value);
const getPriceId = (plan: Plan) => process.env[PLAN_PRICE_ENV[plan]];

export const getPaymentConfig = () => ({
  checkoutEnabled: process.env.STRIPE_CHECKOUT_ENABLED === 'true',
  plans: { pro_monthly: Boolean(getPriceId('pro_monthly')), pro_yearly: Boolean(getPriceId('pro_yearly')) },
});

function getStripe(): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error('STRIPE_SECRET_KEY is not configured');
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

/** Stripe の申し込み画面を作る。受付は STRIPE_CHECKOUT_ENABLED=true のときだけ */
export async function createCheckout(userId: number, plan: unknown) {
  if (!getPaymentConfig().checkoutEnabled) throw new UserError('現在サブスクリプションの受付を停止しています', 503);
  if (!isPlan(plan)) throw new UserError('plan が不正です', 400);
  const price = getPriceId(plan);
  if (!price) throw new UserError('現在このプランはご利用いただけません', 503);

  const stripe = getStripe();
  const user = await getUser(userId);
  const customer = user.stripeCustomerId ?? await saveStripeCustomer(
    userId, (await stripe.customers.create({ email: user.email, name: user.name, metadata: { userId } })).id,
  );
  const session = await stripe.checkout.sessions.create({
    customer,
    payment_method_types: ['card'],
    line_items: [{ price, quantity: 1 }],
    mode: 'subscription',
    success_url: `${getFrontendUrl()}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${getFrontendUrl()}/payment/cancel`,
    metadata: { userId, plan },
  });
  // 申し込み画面のURLを返す前に保存する。先に行がないと、完了の通知が届いても記録されない
  await addPayment({ userId, stripeSessionId: session.id, status: 'pending', amount: 0, currency: 'jpy', description: 'subscription' });
  return { url: session.url, sessionId: session.id };
}

/** Stripe の管理画面（解約、支払い方法の変更）を作る。受付を止めていても使える */
export async function createPortal(userId: number) {
  const { stripeCustomerId } = await getUser(userId);
  if (!stripeCustomerId) throw new UserError('Stripe顧客情報が見つかりません', 400);
  const session = await getStripe().billingPortal.sessions.create({ customer: stripeCustomerId, return_url: `${getFrontendUrl()}/payment` });
  return { url: session.url };
}
