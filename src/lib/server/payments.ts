import Stripe from 'stripe';
import type { RowDataPacket } from 'mysql2/promise';

import type { AuthUser } from '@/lib/server/auth';
import { getMysqlPool } from '@/lib/server/mysql';

interface PaymentUserRow extends RowDataPacket {
  id: number | string;
  name: string;
  email: string;
  stripeCustomerId: string | null;
}

export interface PaymentResult {
  body: unknown;
  status: 200;
  source: 'db';
}

export class PaymentError extends Error {
  status: 400 | 404 | 503;

  constructor(message: string, status: 400 | 404 | 503) {
    super(message);
    this.name = 'PaymentError';
    this.status = status;
  }
}

function getStripe(): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw new Error('STRIPE_SECRET_KEY is not configured');
  }

  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

// クライアントからは Price ID を受け取らず、プラン名だけを受け取る。
// Price ID をそのまま受け付けると、同じ Stripe アカウント内の別の価格（テスト用の安い価格など）で加入できてしまうため。
const PLAN_PRICE_ENV = {
  pro_monthly: 'STRIPE_PRO_MONTHLY_PRICE_ID',
  pro_yearly: 'STRIPE_PRO_YEARLY_PRICE_ID',
} as const;

export type PlanKey = keyof typeof PLAN_PRICE_ENV;

function isPlanKey(value: unknown): value is PlanKey {
  return typeof value === 'string' && Object.hasOwn(PLAN_PRICE_ENV, value);
}

function getPlanPriceId(plan: PlanKey): string | null {
  return process.env[PLAN_PRICE_ENV[plan]] || null;
}

// 決済の開始は STRIPE_CHECKOUT_ENABLED=true のときだけ許可する。
// 準備中でも本番で動作確認できるよう、admin は常に許可する。
function isCheckoutEnabled(user: AuthUser | null): boolean {
  return process.env.STRIPE_CHECKOUT_ENABLED === 'true' || user?.role === 'admin';
}

export function getPaymentConfig(user: AuthUser | null) {
  return {
    checkoutEnabled: isCheckoutEnabled(user),
    plans: {
      pro_monthly: getPlanPriceId('pro_monthly') !== null,
      pro_yearly: getPlanPriceId('pro_yearly') !== null,
    },
  };
}

function getFrontendUrl(): string {
  return process.env.FRONTEND_URL || 'http://localhost:3000';
}

async function getUser(userId: number): Promise<PaymentUserRow> {
  const [rows] = await getMysqlPool().query<PaymentUserRow[]>(
    `
      SELECT id, name, email, stripeCustomerId
      FROM \`user\`
      WHERE id = ?
        AND deletedAt IS NULL
      LIMIT 1
    `,
    [userId],
  );

  const user = rows[0];
  if (!user) {
    throw new PaymentError('ユーザーが見つかりません', 404);
  }

  return user;
}

async function getOrCreateStripeCustomer(user: PaymentUserRow): Promise<string> {
  if (user.stripeCustomerId) {
    return user.stripeCustomerId;
  }

  const customer = await getStripe().customers.create({
    email: user.email,
    name: user.name,
    metadata: { userId: String(user.id) },
  });

  await getMysqlPool().query(
    `
      UPDATE \`user\`
      SET stripeCustomerId = ?,
          updatedAt = NOW()
      WHERE id = ?
        AND deletedAt IS NULL
    `,
    [customer.id, user.id],
  );

  return customer.id;
}

async function createPendingPayment(params: {
  userId: number | string;
  stripeSessionId: string;
  description?: string;
}): Promise<void> {
  await getMysqlPool().query(
    `
      INSERT INTO payment
        (userId, stripeSessionId, status, amount, currency, description, createdAt, updatedAt)
      VALUES (?, ?, 'pending', 0, 'jpy', ?, NOW(), NOW())
    `,
    [params.userId, params.stripeSessionId, params.description ?? null],
  );
}

async function createSubscriptionSessionInDb(
  user: AuthUser,
  payload: unknown,
): Promise<PaymentResult> {
  if (!isCheckoutEnabled(user)) {
    throw new PaymentError('現在サブスクリプションの受付を停止しています', 503);
  }

  const body = payload as { plan?: unknown } | null;
  const plan = body?.plan;
  if (!isPlanKey(plan)) {
    throw new PaymentError('plan が不正です', 400);
  }

  const priceId = getPlanPriceId(plan);
  if (!priceId) {
    throw new PaymentError('現在このプランはご利用いただけません', 503);
  }

  const dbUser = await getUser(user.userId);
  const customerId = await getOrCreateStripeCustomer(dbUser);
  const session = await getStripe().checkout.sessions.create({
    customer: customerId,
    payment_method_types: ['card'],
    line_items: [{ price: priceId, quantity: 1 }],
    mode: 'subscription',
    success_url: `${getFrontendUrl()}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${getFrontendUrl()}/payment/cancel`,
    metadata: {
      userId: String(dbUser.id),
      plan,
    },
  });

  await createPendingPayment({
    userId: dbUser.id,
    stripeSessionId: session.id,
    description: 'subscription',
  });

  return {
    body: { url: session.url, sessionId: session.id },
    status: 200,
    source: 'db',
  };
}

async function createPortalSessionInDb(userId: number): Promise<PaymentResult> {
  const user = await getUser(userId);

  if (!user.stripeCustomerId) {
    throw new PaymentError('Stripe顧客情報が見つかりません', 400);
  }

  const session = await getStripe().billingPortal.sessions.create({
    customer: user.stripeCustomerId,
    return_url: `${getFrontendUrl()}/payment`,
  });

  return {
    body: { url: session.url },
    status: 200,
    source: 'db',
  };
}

export async function createSubscriptionSession(
  user: AuthUser,
  payload: unknown,
): Promise<PaymentResult> {
  try {
    return await createSubscriptionSessionInDb(user, payload);
  } catch (error) {
    if (error instanceof PaymentError) throw error;
    console.error('Failed to create subscription session in DB.', error);
    throw error;
  }
}

export async function createPortalSession(
  userId: number,
): Promise<PaymentResult> {
  try {
    return await createPortalSessionInDb(userId);
  } catch (error) {
    if (error instanceof PaymentError) throw error;
    console.error('Failed to create portal session in DB.', error);
    throw error;
  }
}
