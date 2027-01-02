import { QUIZ_TABLE, isThrottled, queryAll } from './db';
import type { Listing } from './quiz';

export const LISTING_TTL_MS = 5 * 60_000;
const RETRY_MS = 60_000;

interface Entry { rows?: Listing[]; expiresAt: number; strong: boolean; loading?: Promise<Listing[]> }

// ページと API はビルドで別々のモジュールになりうるので、両方から同じものが見える globalThis に置く
const shared = globalThis as typeof globalThis & { quizListings?: Map<number, Entry> };
const entries = (shared.quizListings ??= new Map());

async function load(categoryId: number, entry: Entry, now: number): Promise<Listing[]> {
  try {
    entry.rows = await queryAll<Listing>({
      TableName: QUIZ_TABLE, ConsistentRead: entry.strong,
      KeyConditionExpression: 'pk = :pk', ExpressionAttributeValues: { ':pk': `CATQUIZ#${categoryId}` },
    });
    entry.strong = false;
    entry.expiresAt = now + LISTING_TTL_MS;
  } catch (error) {
    if (!entry.rows || !isThrottled(error)) throw error;
    // 読み込みの上限を超えたら、前の一覧を1分だけ使う。続けて読むと、ほかの表示まで断られるため
    entry.expiresAt = now + RETRY_MS;
  } finally {
    entry.loading = undefined;
  }
  return entry.rows;
}

/**
 * カテゴリーの問題一覧の行を番号順に返す。表示のたびに読むと固定した読み込みの量を超えるので、メモリに5分持つ。
 * 同時に来た表示は、1回の読み込みを共有する。ほかのサーバーでの変更は、最大5分遅れて出る
 */
export async function getListings(categoryId: number, now = Date.now()): Promise<Listing[]> {
  let entry = entries.get(categoryId);
  if (!entry) entries.set(categoryId, entry = { expiresAt: 0, strong: false });
  if (entry.rows && now < entry.expiresAt) return entry.rows;
  return entry.loading ??= load(categoryId, entry, now);
}

/**
 * クイズを変更したあとに呼ぶ。次の表示で、変更が必ず入る強い整合の読み込みをする。
 * 新しい Entry に置き換えるので、変更前に始まった読み込みの結果は使われない
 */
export function invalidateListings(categoryId: number): void {
  entries.set(categoryId, { rows: entries.get(categoryId)?.rows, expiresAt: 0, strong: true });
}
