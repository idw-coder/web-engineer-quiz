import { intentKey, historyKey, paymentKey, type Payment } from '@/lib/server/payment';
import { type Answer, type User, keys } from '@/lib/server/user';
import { toIso } from './mysql.mts';

export interface UserSource {
  users: { id: number; name: string; email: string; googleId: string | null; microsoftId: string | null; stripeCustomerId: string | null; createdAt: string; updatedAt: string; deletedAt: string | null }[];
  meta: { userId: number; metaKey: string; metaValue: string | null }[];
  sessions: { id: string; userId: number; expiresAt: string }[];
  answers: { userId: number; quizId: number; categoryId: number; isCorrect: number; answeredAt: string }[];
  payments: { userId: number; stripeSessionId: string; stripePaymentIntentId: string | null; status: string; amount: number; currency: string; description: string | null; createdAt: string; updatedAt: string }[];
  nextUserId: number;
}
export type Item = { pk: string; sk: string } & Record<string, unknown>;

/** メッセージには、メールなどの個人情報を入れない */
export class ImportError extends Error {}
function check(rows: unknown[], message: string): void {
  if (rows.length > 0) throw new ImportError(`${message}: ${rows.length} 件`);
}

const ROLES = new Set(['user', 'editor', 'admin']);

/**
 * MySQL の行から、user テーブルに書く行を作る。DB には触らない。
 * 値のない項目は書かない。user.ts が「項目がないこと」を条件に使うので、null や false を書くと動きが変わる
 */
export function toUserItems(source: UserSource, now = Date.now()): { items: Item[]; counter: Item; skipped: { sessions: number; answers: number } } {
  const { users, meta, sessions, answers, payments } = source;
  const userIds = new Set(users.map((user) => user.id));
  const roles = new Map(meta.map((row) => [row.userId, row.metaValue || 'user']));
  const payers = new Set(payments.map((payment) => payment.userId));
  check(meta.filter((row) => row.metaKey !== 'role'), 'role 以外の user_meta');
  check([...roles.values()].filter((role) => !ROLES.has(role)), '知らない role');
  // MySQL はアクセント記号の違いも同じとみなす。英数字と記号だけなら、小文字にそろえれば同じ判定になる
  check(users.filter((user) => !/^[\x21-\x7e]+$/.test(user.email)), '英数字と記号以外を含むメール');
  check(payments.filter((payment) => !userIds.has(payment.userId)), 'ユーザーのいない決済');

  const items: Item[] = [];
  for (const row of users) {
    const user: User = {
      id: row.id, name: row.name, email: row.email, role: roles.get(row.id) ?? 'user',
      ...(row.googleId ? { googleId: row.googleId } : {}),
      // Microsoft ログインは廃止した。連携の番号は残すが、ログインには使わない
      ...(row.microsoftId ? { microsoftId: row.microsoftId } : {}),
      ...(row.stripeCustomerId ? { stripeCustomerId: row.stripeCustomerId } : {}),
      ...(payers.has(row.id) ? { hasPayments: true } : {}),
      createdAt: toIso(row.createdAt), updatedAt: toIso(row.updatedAt),
      ...(row.deletedAt ? { deletedAt: toIso(row.deletedAt) } : {}),
    };
    items.push({ ...keys.user(row.id), ...user }, { ...keys.email(row.email), userId: row.id });
    if (row.googleId) items.push({ ...keys.google(row.googleId), userId: row.id });
    if (row.stripeCustomerId) items.push({ ...keys.stripe(row.stripeCustomerId), userId: row.id });
  }

  const liveSessions = sessions.filter((row) => userIds.has(row.userId) && Date.parse(toIso(row.expiresAt)) > now);
  for (const row of liveSessions) {
    const expiresAt = Date.parse(toIso(row.expiresAt));
    // id はすでにトークンのハッシュなので、keys.session（トークンをハッシュにする）は使わない
    items.push({ pk: `SESSION#${row.id}`, sk: 'SESSION', userId: row.userId, expiresAt, ttl: Math.floor(expiresAt / 1000) });
  }

  // answered_at はアプリの動く環境の時刻で書かれている。本番は UTC
  const knownAnswers = answers.filter((row) => userIds.has(row.userId));
  for (const row of knownAnswers) {
    const answeredAt = toIso(row.answeredAt);
    const answer: Answer = { quizId: row.quizId, categoryId: row.categoryId, isCorrect: Boolean(row.isCorrect), answeredAt };
    items.push({ ...keys.answer(row.userId, answeredAt, row.quizId), ...answer });
  }

  for (const row of payments) {
    const payment: Payment = {
      id: row.stripeSessionId, userId: row.userId, stripeSessionId: row.stripeSessionId, status: row.status,
      amount: row.amount, currency: row.currency,
      ...(row.stripePaymentIntentId ? { stripePaymentIntentId: row.stripePaymentIntentId } : {}),
      ...(row.description ? { description: row.description } : {}),
      createdAt: toIso(row.createdAt), updatedAt: toIso(row.updatedAt),
    };
    const { stripeSessionId } = payment;
    items.push({ ...paymentKey(stripeSessionId), ...payment }, { ...historyKey(payment), stripeSessionId });
    if (payment.stripePaymentIntentId) items.push({ ...intentKey(payment.stripePaymentIntentId), stripeSessionId });
  }

  const seen = new Set<string>();
  check(items.filter(({ pk, sk }) => seen.size === seen.add(`${pk}\n${sk}`).size), 'キーの重複');
  return {
    items,
    // 消したユーザーの番号を使い回さないよう、MySQL の次の番号も見る
    counter: { pk: 'COUNTER', sk: 'USER', value: Math.max(source.nextUserId - 1, 0, ...userIds) },
    skipped: { sessions: sessions.length - liveSessions.length, answers: answers.length - knownAnswers.length },
  };
}
