import { PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import type Stripe from 'stripe';

import { TransactFailed, USER_TABLE, backoff, db, queryAll, transact } from './db.ts';
import { NOT_EXISTS, type User, UserError, findByReservation, getItem, getUser, keys } from './user.ts';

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
    if (!saved) throw error;
    return saved;
  }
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
