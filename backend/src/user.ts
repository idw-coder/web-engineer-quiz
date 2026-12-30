import { createHash, randomBytes } from 'node:crypto';
import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { DeleteCommand, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';

import { TransactFailed, type TransactStep, USER_TABLE, allocateIds, backoff, batchWrite, db, queryAll, transact } from './db.ts';

export interface User {
  id: number; name: string; email: string; role: string; googleId?: string; microsoftId?: string; stripeCustomerId?: string; hasPayments?: boolean; createdAt: string; updatedAt: string; deletedAt?: string;
}
export interface Answer { quizId: number; categoryId: number; isCorrect: boolean; answeredAt: string }

export const SESSION_SECONDS = 60 * 60 * 24 * 7;
export const NOT_EXISTS = 'attribute_not_exists(pk)';
export const keys = {
  // 管理画面の一覧を1回の Query で読めるよう、全員を同じ pk に置く
  user: (id: number) => ({ pk: 'USER', sk: String(id).padStart(10, '0') }),
  email: (email: string) => ({ pk: `EMAIL#${email.toLowerCase()}`, sk: 'EMAIL' }),
  google: (sub: string) => ({ pk: `GOOGLE#${sub}`, sk: 'GOOGLE' }),
  stripe: (customerId: string) => ({ pk: `STRIPE#${customerId}`, sk: 'STRIPE' }),
  session: (token: string) => ({ pk: `SESSION#${createHash('sha256').update(token).digest('hex')}`, sk: 'SESSION' }),
  // 新しい順に読めるよう、日時を先に置く
  answer: (userId: number, answeredAt: string, quizId: number) => ({ pk: `USER#${userId}`, sk: `ANSWER#${answeredAt}#${quizId}` }),
};

export class UserError extends Error {
  constructor(message: string, readonly status: 400 | 401 | 404 | 409 | 503 = 401) { super(message); }
}

export async function getItem<T>(Key: { pk: string; sk: string }): Promise<T | undefined> {
  return (await db.send(new GetCommand({ TableName: USER_TABLE, Key, ConsistentRead: true }))).Item as T | undefined;
}

export async function findByReservation(key: { pk: string; sk: string }): Promise<User | undefined> {
  const reserved = await getItem<{ userId: number }>(key);
  return reserved ? getItem<User>(keys.user(reserved.userId)) : undefined;
}

/** email は確認済み（email_verified: true）であることを、呼び出す側で確かめておく */
export async function findOrCreateGoogleUser(profile: { sub: string; email: string; name?: string }): Promise<User> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const linked = await findByReservation(keys.google(profile.sub));
    if (linked) {
      if (linked.deletedAt) throw new UserError('Deleted user');
      return linked;
    }
    const now = new Date().toISOString();
    const existing = await findByReservation(keys.email(profile.email));
    if (existing?.deletedAt || existing?.googleId) throw new UserError('Email belongs to another account');

    const reserveGoogle = (userId: number) => ({
      label: 'google',
      op: { Put: { TableName: USER_TABLE, Item: { ...keys.google(profile.sub), userId }, ConditionExpression: NOT_EXISTS } },
    });
    try {
      if (existing) {
        await transact([
          { label: 'user', op: { Update: {
            TableName: USER_TABLE, Key: keys.user(existing.id),
            UpdateExpression: 'SET googleId = :sub, updatedAt = :now',
            ConditionExpression: 'attribute_exists(pk) AND attribute_not_exists(googleId) AND attribute_not_exists(deletedAt)',
            ExpressionAttributeValues: { ':sub': profile.sub, ':now': now },
          } } },
          reserveGoogle(existing.id),
        ]);
      } else {
        const id = await allocateIds(USER_TABLE, 'USER');
        const user: User = { id, name: profile.name || profile.email, email: profile.email, role: 'user', googleId: profile.sub, createdAt: now, updatedAt: now };
        await transact([
          { label: 'user', op: { Put: { TableName: USER_TABLE, Item: { ...keys.user(id), ...user }, ConditionExpression: NOT_EXISTS } } },
          { label: 'email', op: { Put: { TableName: USER_TABLE, Item: { ...keys.email(profile.email), userId: id }, ConditionExpression: NOT_EXISTS } } },
          reserveGoogle(id),
        ]);
      }
    } catch (error) {
      // 同時にログインした別のリクエストが先に作った。読み直せば見つかる
      if (!(error instanceof TransactFailed)) throw error;
      await backoff(attempt);
    }
  }
  const user = await findByReservation(keys.google(profile.sub));
  if (!user || user.deletedAt) throw new UserError('Login failed');
  return user;
}

export async function createSession(userId: number, now = Date.now()): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = now + SESSION_SECONDS * 1000;
  await db.send(new PutCommand({
    TableName: USER_TABLE,
    // ttl は期限切れの行を自動で消すための秒。削除は遅れるので、ログインの判定には expiresAt を使う
    Item: { ...keys.session(token), userId, expiresAt, ttl: Math.floor(expiresAt / 1000) },
  }));
  return token;
}

export async function findSessionUser(token: string, now = Date.now()) {
  if (!token) return null;
  const session = await getItem<{ userId: number; expiresAt: number }>(keys.session(token));
  if (!session || session.expiresAt <= now) return null;
  const user = await getItem<User>(keys.user(session.userId));
  return user && !user.deletedAt ? { userId: user.id, email: user.email, role: user.role } : null;
}

export async function deleteSession(token: string): Promise<void> {
  await db.send(new DeleteCommand({ TableName: USER_TABLE, Key: keys.session(token) }));
}

/** 保存したら true、同じ回答がすでにあれば false */
export async function addAnswer(userId: number, answer: Answer): Promise<boolean> {
  const date = new Date(answer.answeredAt);
  date.setMilliseconds(0);
  const answeredAt = date.toISOString();
  try {
    await db.send(new PutCommand({
      TableName: USER_TABLE,
      Item: { ...keys.answer(userId, answeredAt, answer.quizId), ...answer, answeredAt },
      ConditionExpression: NOT_EXISTS,
    }));
    return true;
  } catch (error) {
    if (error instanceof ConditionalCheckFailedException) return false;
    throw error;
  }
}

export async function getAnswers(userId: number): Promise<Answer[]> {
  const rows = await queryAll<Answer>({
    TableName: USER_TABLE, ScanIndexForward: false, ConsistentRead: true,
    KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
    ExpressionAttributeValues: { ':pk': `USER#${userId}`, ':prefix': 'ANSWER#' },
  });
  return rows.map(({ quizId, categoryId, isCorrect, answeredAt }) => ({ quizId, categoryId, isCorrect, answeredAt }));
}

export async function getUser(id: number): Promise<User> {
  const user = await getItem<User>(keys.user(id));
  if (!user || user.deletedAt) throw new UserError('User not found', 404);
  return user;
}

export async function getUsers(): Promise<User[]> {
  const rows = await queryAll<User>({
    TableName: USER_TABLE, ConsistentRead: true,
    KeyConditionExpression: 'pk = :pk', ExpressionAttributeValues: { ':pk': 'USER' },
  });
  return rows.filter((user) => !user.deletedAt);
}

export async function updateUser(id: number, input: { name?: string; email?: string; role?: string }): Promise<User> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await getUser(id);
    const email = input.email || current.email;
    const steps: TransactStep[] = [{
      label: 'user',
      op: { Update: {
        TableName: USER_TABLE, Key: keys.user(id),
        UpdateExpression: 'SET #name = :name, email = :email, #role = :role, updatedAt = :now',
        ConditionExpression: 'email = :oldEmail AND attribute_not_exists(deletedAt)',
        ExpressionAttributeNames: { '#name': 'name', '#role': 'role' },
        ExpressionAttributeValues: {
          ':name': input.name || current.name, ':email': email, ':role': input.role || current.role,
          ':now': new Date().toISOString(), ':oldEmail': current.email,
        },
      } },
    }];
    if (email.toLowerCase() !== current.email.toLowerCase()) {
      steps.push(
        { label: 'email', op: { Put: { TableName: USER_TABLE, Item: { ...keys.email(email), userId: id }, ConditionExpression: NOT_EXISTS } } },
        { label: 'oldEmail', op: { Delete: { TableName: USER_TABLE, Key: keys.email(current.email) } } },
      );
    }
    try {
      await transact(steps);
      return await getUser(id);
    } catch (error) {
      if (!(error instanceof TransactFailed)) throw error;
      if (error.failed.includes('email')) throw new UserError('Email already in use', 409);
      await backoff(attempt);
    }
  }
  throw new UserError('Busy', 503);
}

async function deleteAnswers(userId: number): Promise<number> {
  const answers = await queryAll<{ pk: string; sk: string }>({
    TableName: USER_TABLE, ConsistentRead: true,
    KeyConditionExpression: 'pk = :pk', ExpressionAttributeValues: { ':pk': `USER#${userId}` },
    ProjectionExpression: 'pk, sk',
  });
  await batchWrite(USER_TABLE, answers.map(({ pk, sk }) => ({ DeleteRequest: { Key: { pk, sk } } })));
  return answers.length;
}

/**
 * 物理削除。決済履歴があるユーザーは消せない（今の外部キーと同じ）。回答履歴はユーザーを消したあとに消す。
 * 途中で失敗して回答だけが残ったときは、もう一度削除すると残りを消す
 */
export async function deleteUser(id: number, currentUserId: number): Promise<void> {
  if (id === currentUserId) throw new UserError('自分自身は削除できません', 400);
  for (let attempt = 0; ; attempt++) {
    const user = await getItem<User>(keys.user(id));
    if (!user) {
      if (await deleteAnswers(id) > 0) return;
      throw new UserError('User not found', 404);
    }
    if (user.hasPayments) throw new UserError('決済履歴があるため削除できません', 409);
    const reservations = [
      keys.email(user.email),
      ...(user.googleId ? [keys.google(user.googleId)] : []),
      ...(user.stripeCustomerId ? [keys.stripe(user.stripeCustomerId)] : []),
    ];
    try {
      await transact([
        { label: 'user', op: { Delete: {
          TableName: USER_TABLE, Key: keys.user(id),
          ConditionExpression: 'attribute_not_exists(hasPayments) AND updatedAt = :updatedAt',
          ExpressionAttributeValues: { ':updatedAt': user.updatedAt },
        } } },
        ...reservations.map((Key) => ({ label: 'reservation', op: { Delete: { TableName: USER_TABLE, Key } } })),
      ]);
      break;
    } catch (error) {
      if (!(error instanceof TransactFailed)) throw error;
      if (attempt >= 5) throw new UserError('Busy', 503);
      await backoff(attempt);
    }
  }
  await deleteAnswers(id);
}

/** 未ログイン中の回答をまとめて保存し、新しく保存した件数を返す */
export async function syncAnswers(userId: number, answers: Answer[]): Promise<number> {
  let synced = 0;
  for (let i = 0; i < answers.length; i += 20) {
    const added = await Promise.all(answers.slice(i, i + 20).map((answer) => addAnswer(userId, answer)));
    synced += added.filter(Boolean).length;
  }
  return synced;
}
