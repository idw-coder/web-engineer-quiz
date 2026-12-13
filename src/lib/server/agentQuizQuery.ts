/**
 * GET /api/agent/quizzes のクエリ検証とカーソルの作成・解読。
 *
 * scripts/tests から直接読み込むため、`@/` エイリアスや拡張子なしの相対 import を使わない。
 * 型の自動変換や範囲への丸めはしない。想定外の値はすべて 400 にする。
 */

export const AGENT_QUIZ_LIST_DEFAULT_LIMIT = 50;
export const AGENT_QUIZ_LIST_MAX_LIMIT = 100;

const CATEGORY_SLUG_MAX_LENGTH = 255;
const POSITIVE_INTEGER_PATTERN = /^[1-9][0-9]*$/;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

export interface AgentQuizListCursor {
  /** カーソルを発行したときのカテゴリーID。別のカテゴリーで使われたら 400 にする */
  categoryId: number;
  /** このIDより大きいクイズから返す */
  afterId: number;
}

export interface AgentQuizListQuery {
  categorySlug: string;
  limit: number;
  cursor: AgentQuizListCursor | null;
}

export type AgentQuizListQueryResult =
  | { ok: true; value: AgentQuizListQuery }
  | { ok: false; error: string };

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function encodeAgentQuizCursor(cursor: AgentQuizListCursor): string {
  return Buffer.from(JSON.stringify({ c: cursor.categoryId, a: cursor.afterId }), 'utf8').toString(
    'base64url',
  );
}

/** 不正な値なら null。自分が発行した形と1文字でも違えば受け付けない */
export function decodeAgentQuizCursor(value: string): AgentQuizListCursor | null {
  if (!BASE64URL_PATTERN.test(value)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;

  const { c, a, ...rest } = parsed as Record<string, unknown>;
  if (Object.keys(rest).length > 0 || !isPositiveSafeInteger(c) || !isPositiveSafeInteger(a)) {
    return null;
  }

  const cursor = { categoryId: c, afterId: a };
  return encodeAgentQuizCursor(cursor) === value ? cursor : null;
}

function getSingle(
  params: URLSearchParams,
  name: string,
): { ok: true; value: string | null } | { ok: false; error: string } {
  const values = params.getAll(name);
  if (values.length > 1) {
    return { ok: false, error: `${name} must be specified at most once` };
  }

  return { ok: true, value: values[0] ?? null };
}

export function parseAgentQuizListQuery(params: URLSearchParams): AgentQuizListQueryResult {
  const category = getSingle(params, 'category');
  if (!category.ok) return category;
  if (!category.value) {
    return { ok: false, error: 'category is required' };
  }
  if (category.value.length > CATEGORY_SLUG_MAX_LENGTH) {
    return { ok: false, error: 'category is too long' };
  }

  const limitParam = getSingle(params, 'limit');
  if (!limitParam.ok) return limitParam;

  let limit = AGENT_QUIZ_LIST_DEFAULT_LIMIT;
  if (limitParam.value !== null) {
    const parsed = POSITIVE_INTEGER_PATTERN.test(limitParam.value)
      ? Number(limitParam.value)
      : Number.NaN;
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > AGENT_QUIZ_LIST_MAX_LIMIT) {
      return {
        ok: false,
        error: `limit must be an integer between 1 and ${AGENT_QUIZ_LIST_MAX_LIMIT}`,
      };
    }
    limit = parsed;
  }

  const cursorParam = getSingle(params, 'cursor');
  if (!cursorParam.ok) return cursorParam;

  let cursor: AgentQuizListCursor | null = null;
  if (cursorParam.value !== null) {
    cursor = decodeAgentQuizCursor(cursorParam.value);
    if (!cursor) {
      return { ok: false, error: 'Invalid cursor' };
    }
  }

  return { ok: true, value: { categorySlug: category.value, limit, cursor } };
}
