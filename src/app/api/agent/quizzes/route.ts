import { NextResponse } from 'next/server';

import { verifyAgentAuthorization } from '@/lib/server/agentAuth';
import { createAgentQuizzes, describeDbError } from '@/lib/server/agentQuizCreate';
import {
  AGENT_CREATE_ALLOWED_CATEGORIES,
  AGENT_QUIZ_CREATE_MAX_BODY_BYTES,
  isAgentCreateCategoryAllowed,
  validateAgentQuizCreateBody,
} from '@/lib/server/agentQuizCreateRules';
import { encodeAgentQuizCursor, parseAgentQuizListQuery } from '@/lib/server/agentQuizQuery';
import { findAgentQuizCategory, listAgentQuizzes } from '@/lib/server/agentQuizzes';
import { type RateLimiter, createRateLimiter } from '@/lib/server/agentRateLimit';
import { readJsonBodyWithLimit } from '@/lib/server/agentRequestBody';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// メモリ上のカウンタ。本番はコンテナ1つ・プロセス1つで動かしている前提で、
// 複数プロセスにすると上限はプロセス数倍に緩む（agentRateLimit.ts 参照）
const rateLimiter = createRateLimiter({ limit: 60, windowMs: 60_000 });
const createRateLimiterForPost = createRateLimiter({ limit: 10, windowMs: 60_000 });

function json(body: unknown, status: number, headers: Record<string, string> = {}): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', ...headers },
  });
}

type AuthorizeResult =
  | { ok: true }
  | { ok: false; result: 'not_found' | 'unauthorized' | 'rate_limited'; response: NextResponse };

function authorize(request: Request, limiter: RateLimiter): AuthorizeResult {
  const tokenHash = process.env.QUIZ_AGENT_TOKEN_SHA256;
  const auth = verifyAgentAuthorization(request.headers.get('authorization'), tokenHash);

  if (!auth.ok) {
    if (auth.status === 404) {
      return { ok: false, result: 'not_found', response: json({ error: 'Not found' }, 404) };
    }
    return {
      ok: false,
      result: 'unauthorized',
      response: json({ error: 'Unauthorized' }, 401, { 'WWW-Authenticate': 'Bearer' }),
    };
  }

  // トークンは1つなので、実質すべてのリクエストで1つのカウンタを共有する
  const rate = limiter.consume(tokenHash ?? '', Date.now());
  if (!rate.allowed) {
    return {
      ok: false,
      result: 'rate_limited',
      response: json({ error: 'Too many requests' }, 429, {
        'Retry-After': String(rate.retryAfterSeconds),
      }),
    };
  }

  return { ok: true };
}

export async function GET(request: Request) {
  const authorized = authorize(request, rateLimiter);
  if (!authorized.ok) {
    return authorized.response;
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

/** 監査ログ。Authorization ヘッダーと本文は出さない */
function logCreate(result: string, count: number | null, quizIds: number[] = []): void {
  console.info(
    JSON.stringify({
      at: new Date().toISOString(),
      event: 'agent_quiz_create',
      result,
      count,
      quiz_ids: quizIds,
    }),
  );
}

function countQuizzes(body: unknown): number | null {
  if (typeof body !== 'object' || body === null) return null;
  const quizzes = (body as { quizzes?: unknown }).quizzes;
  return Array.isArray(quizzes) ? quizzes.length : null;
}

export async function POST(request: Request) {
  const authorized = authorize(request, createRateLimiterForPost);
  if (!authorized.ok) {
    logCreate(authorized.result, null);
    return authorized.response;
  }

  const body = await readJsonBodyWithLimit(request, AGENT_QUIZ_CREATE_MAX_BODY_BYTES);
  if (!body.ok) {
    logCreate(body.error, null);
    return json({ error: body.error }, body.status);
  }

  const validation = validateAgentQuizCreateBody(body.value);
  if (!validation.ok) {
    logCreate('validation_failed', countQuizzes(body.value));
    return json({ error: 'validation_failed', errors: validation.errors }, 400);
  }

  const input = validation.value;
  const count = input.quizzes.length;

  if (!isAgentCreateCategoryAllowed(input.category)) {
    logCreate('category_not_allowed', count);
    return json(
      { error: 'category_not_allowed', allowed_categories: AGENT_CREATE_ALLOWED_CATEGORIES },
      403,
    );
  }

  try {
    const outcome = await createAgentQuizzes(input);

    switch (outcome.kind) {
      case 'category_not_found':
        logCreate('category_not_found', count);
        return json({ error: 'category_not_found' }, 404);

      case 'unknown_tags':
        logCreate('validation_failed', count);
        return json({ error: 'validation_failed', errors: outcome.errors }, 400);

      case 'lock_timeout':
        logCreate('lock_timeout', count);
        return json({ error: 'lock_timeout' }, 503);

      case 'already_created':
        logCreate('already_created', count, outcome.quizzes.map((quiz) => quiz.id));
        return json({ status: 'already_created', quizzes: outcome.quizzes }, 200);

      case 'slug_conflict':
        logCreate('slug_conflict', count);
        return json({ error: 'slug_conflict', conflicts: outcome.conflicts }, 409);

      case 'duplicate_question':
        logCreate('duplicate_question', count);
        return json({ error: 'duplicate_question', duplicates: outcome.duplicates }, 409);

      // いつ枠が空くかを正確に出せないので、Retry-After は付けない
      case 'daily_limit_exceeded':
        logCreate('daily_limit_exceeded', count);
        return json(
          {
            error: 'daily_limit_exceeded',
            limit: outcome.limit,
            used: outcome.used,
            requested: outcome.requested,
          },
          429,
        );

      case 'created':
        logCreate('created', count, outcome.quizzes.map((quiz) => quiz.id));
        return json({ status: 'created', quizzes: outcome.quizzes }, 201);
    }
  } catch (error) {
    console.error('Failed to create quizzes for agent.', describeDbError(error));
    logCreate('error', count);
    return json({ error: 'Internal server error' }, 500);
  }
}
