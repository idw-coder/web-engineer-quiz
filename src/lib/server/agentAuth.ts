import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * AIエージェント用API（/api/agent/...）の Bearer トークン判定。
 *
 * scripts/tests から Node の型除去で直接読み込むため、`@/` エイリアスや
 * 拡張子なしの相対 import を使わない。
 *
 * サーバーはトークンそのものを持たず、環境変数 QUIZ_AGENT_TOKEN_SHA256 に
 * トークン全体（`qz_` 接頭辞を含む）の SHA-256 を小文字16進64桁で置く。
 * 詳細は docs/technical/agent-quiz-api.md。
 */

const TOKEN_HASH_PATTERN = /^[0-9a-f]{64}$/;
const BEARER_PATTERN = /^Bearer +([\x21-\x7e]+)$/i;

export type AgentAuthResult =
  | { ok: true }
  /** 404: 環境変数が未設定か不正。APIの存在を知らせない */
  | { ok: false; status: 404 }
  /** 401: ヘッダーがない、Bearer 以外、トークン不一致 */
  | { ok: false; status: 401 };

/** 保存値が小文字16進64桁なら、比較用の32バイトを返す。未設定・不正なら null */
export function parseAgentTokenHash(value: string | undefined): Buffer | null {
  if (value === undefined || !TOKEN_HASH_PATTERN.test(value)) {
    return null;
  }

  return Buffer.from(value, 'hex');
}

/** Authorization ヘッダーから Bearer トークンを取り出す。形式が違えば null */
export function extractBearerToken(authorization: string | null | undefined): string | null {
  if (!authorization) return null;

  const match = BEARER_PATTERN.exec(authorization);
  return match?.[1] ?? null;
}

export function verifyAgentAuthorization(
  authorization: string | null | undefined,
  tokenHashEnv: string | undefined,
): AgentAuthResult {
  const expected = parseAgentTokenHash(tokenHashEnv);
  if (!expected) {
    return { ok: false, status: 404 };
  }

  const token = extractBearerToken(authorization);
  if (!token) {
    return { ok: false, status: 401 };
  }

  const actual = createHash('sha256').update(token, 'utf8').digest();
  if (!timingSafeEqual(actual, expected)) {
    return { ok: false, status: 401 };
  }

  return { ok: true };
}
