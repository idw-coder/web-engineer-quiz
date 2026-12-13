/**
 * AIエージェント用APIの回数制限（直近 windowMs の間に limit 回まで）。
 *
 * カウンタはこのプロセスのメモリ上にだけある。本番はコンテナ1つ・プロセス1つで
 * 動かしている前提で、プロセスが複数になると上限はその数だけ緩くなり、
 * 再起動するとカウンタは0に戻る。
 *
 * scripts/tests から直接読み込むため、`@/` エイリアスを使わず、時刻は引数で受け取る。
 */

export type RateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

export interface RateLimiter {
  consume(key: string, nowMs: number): RateLimitResult;
}

export function createRateLimiter(options: { limit: number; windowMs: number }): RateLimiter {
  const { limit, windowMs } = options;
  const hits = new Map<string, number[]>();

  return {
    consume(key, nowMs) {
      const recent = (hits.get(key) ?? []).filter((time) => time > nowMs - windowMs);

      if (recent.length >= limit) {
        hits.set(key, recent);
        const oldest = recent[0] ?? nowMs;
        const retryAfterMs = oldest + windowMs - nowMs;
        return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
      }

      recent.push(nowMs);
      hits.set(key, recent);
      return { allowed: true };
    },
  };
}
