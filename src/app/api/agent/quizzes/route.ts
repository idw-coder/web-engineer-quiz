import { NextResponse } from 'next/server';

import { verifyAgentAuthorization } from '@/lib/server/agentAuth';
import { encodeAgentQuizCursor, parseAgentQuizListQuery } from '@/lib/server/agentQuizQuery';
import { findAgentQuizCategory, listAgentQuizzes } from '@/lib/server/agentQuizzes';
import { createRateLimiter } from '@/lib/server/agentRateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// メモリ上のカウンタ。本番はコンテナ1つ・プロセス1つで動かしている前提で、
// 複数プロセスにすると上限はプロセス数倍に緩む（agentRateLimit.ts 参照）
const rateLimiter = createRateLimiter({ limit: 60, windowMs: 60_000 });

function json(body: unknown, status: number, headers: Record<string, string> = {}): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', ...headers },
  });
}

export async function GET(request: Request) {
  const tokenHash = process.env.QUIZ_AGENT_TOKEN_SHA256;
  const auth = verifyAgentAuthorization(request.headers.get('authorization'), tokenHash);

  if (!auth.ok) {
    if (auth.status === 404) {
      return json({ error: 'Not found' }, 404);
    }
    return json({ error: 'Unauthorized' }, 401, { 'WWW-Authenticate': 'Bearer' });
  }

  // トークンは1つなので、実質すべてのリクエストで1つのカウンタを共有する
  const rate = rateLimiter.consume(tokenHash ?? '', Date.now());
  if (!rate.allowed) {
    return json({ error: 'Too many requests' }, 429, {
      'Retry-After': String(rate.retryAfterSeconds),
    });
  }

  const query = parseAgentQuizListQuery(new URL(request.url).searchParams);
  if (!query.ok) {
    return json({ error: query.error }, 400);
  }

  try {
    const { categorySlug, limit, cursor } = query.value;

    const category = await findAgentQuizCategory(categorySlug);
    if (!category) {
      return json({ error: 'Category not found' }, 404);
    }

    if (cursor && cursor.categoryId !== category.id) {
      return json({ error: 'Invalid cursor' }, 400);
    }

    const { quizzes, hasMore } = await listAgentQuizzes(category.id, cursor?.afterId ?? 0, limit);
    const last = quizzes.at(-1);

    return json(
      {
        category,
        quizzes,
        next_cursor:
          hasMore && last ? encodeAgentQuizCursor({ categoryId: category.id, afterId: last.id }) : null,
      },
      200,
    );
  } catch (error) {
    console.error('Failed to list quizzes for agent.', error);
    return json({ error: 'Internal server error' }, 500);
  }
}
