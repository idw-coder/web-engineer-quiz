import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';

import {
  type AgentQuizCreateInput,
  type AgentQuizRef,
  type AgentQuizValidationError,
  type ExistingQuizForComparison,
  type SlugConflict,
  findDuplicateQuestions,
  findUnknownTagErrors,
  isQuizSlugDuplicateError,
  judgeDailyLimit,
  judgeSlugConflicts,
} from '@/lib/server/agentQuizCreateRules';
import { getMysqlPool } from '@/lib/server/mysql';
import { insertQuizChoices, insertQuizTaggings } from '@/lib/server/quizDetail';

/**
 * エージェントが登録した問題の author_id（運営者の user.id）。
 * 登録のたびに、このIDが削除されていない admin のユーザーかを確かめ、違えば登録しない
 */
export const AGENT_QUIZ_AUTHOR_ID = 3;

const LOCK_NAME = 'agent_quiz_create';
const LOCK_TIMEOUT_SECONDS = 10;

export type AgentQuizCreateOutcome =
  | { kind: 'category_not_found' }
  | { kind: 'unknown_tags'; errors: AgentQuizValidationError[] }
  | { kind: 'lock_timeout' }
  | { kind: 'already_created'; quizzes: AgentQuizRef[] }
  | { kind: 'slug_conflict'; conflicts: SlugConflict[] }
  | { kind: 'duplicate_question'; duplicates: AgentQuizRef[] }
  | { kind: 'daily_limit_exceeded'; limit: number; used: number; requested: number }
  | { kind: 'created'; quizzes: AgentQuizRef[] };

export class AgentQuizAuthorError extends Error {
  constructor(authorId: number) {
    super(`AGENT_QUIZ_AUTHOR_ID (${authorId}) is not an active admin user`);
    this.name = 'AgentQuizAuthorError';
  }
}

interface IdRow extends RowDataPacket {
  id: number;
}

interface SlugRow extends RowDataPacket {
  slug: string;
}

interface ExistingQuizRow extends RowDataPacket {
  id: number;
  slug: string;
  category_id: number;
  question: string;
  explanation: string | null;
  deleted_at: Date | string | null;
}

interface ExistingChoiceRow extends RowDataPacket {
  quiz_id: number;
  choice_text: string;
  is_correct: number | boolean;
}

interface ExistingTagRow extends RowDataPacket {
  quiz_id: number;
  slug: string;
}

interface QuestionRow extends RowDataPacket {
  id: number;
  question: string;
}

interface CountRow extends RowDataPacket {
  count: number | string;
}

function placeholders(values: unknown[]): string {
  return values.map(() => '?').join(', ');
}

/**
 * ログに出すDBエラーの内容。mysql2 のエラーは実行したSQL（挿入した本文を含む）を持つので、それは出さない
 */
export function describeDbError(error: unknown): Record<string, unknown> {
  if (typeof error !== 'object' || error === null) return { message: String(error) };

  const { name, code, errno, sqlState, sqlMessage, message } = error as Record<string, unknown>;
  return { name, code, errno, sqlState, message: sqlMessage ?? message };
}

async function findCategoryId(connection: PoolConnection, slug: string): Promise<number | null> {
  const [rows] = await connection.query<IdRow[]>(
    `
      SELECT id
      FROM quiz_category
      WHERE slug = ?
        AND deleted_at IS NULL
      LIMIT 1
    `,
    [slug],
  );

  const row = rows[0];
  return row ? Number(row.id) : null;
}

async function findExistingTagSlugs(connection: PoolConnection, slugs: string[]): Promise<string[]> {
  if (slugs.length === 0) return [];

  const [rows] = await connection.query<SlugRow[]>(
    `
      SELECT slug
      FROM quiz_tag
      WHERE slug IN (${placeholders(slugs)})
    `,
    slugs,
  );
  return rows.map((row) => row.slug);
}

async function assertAuthorIsActiveAdmin(connection: PoolConnection, authorId: number): Promise<void> {
  const [rows] = await connection.query<IdRow[]>(
    `
      SELECT u.id
      FROM \`user\` u
      INNER JOIN user_meta role_meta
        ON role_meta.userId = u.id
       AND role_meta.metaKey = 'role'
      WHERE u.id = ?
        AND u.deletedAt IS NULL
        AND role_meta.metaValue = 'admin'
      LIMIT 1
    `,
    [authorId],
  );

  if (rows.length === 0) {
    throw new AgentQuizAuthorError(authorId);
  }
}

/** slug が一致する既存の問題を、削除済みの行も含めて返す */
async function findQuizzesBySlug(
  connection: PoolConnection,
  slugs: string[],
): Promise<ExistingQuizForComparison[]> {
  const [quizRows] = await connection.query<ExistingQuizRow[]>(
    `
      SELECT id, slug, category_id, question, explanation, deleted_at
      FROM quiz
      WHERE slug IN (${placeholders(slugs)})
    `,
    slugs,
  );
  if (quizRows.length === 0) return [];

  const quizIds = quizRows.map((row) => Number(row.id));

  const [choiceRows] = await connection.query<ExistingChoiceRow[]>(
    `
      SELECT quiz_id, choice_text, is_correct
      FROM quiz_choice
      WHERE quiz_id IN (${placeholders(quizIds)})
      ORDER BY quiz_id ASC, COALESCE(display_order, 0) ASC, id ASC
    `,
    quizIds,
  );

  const [tagRows] = await connection.query<ExistingTagRow[]>(
    `
      SELECT tagging.quiz_id, tag.slug
      FROM quiz_tagging tagging
      INNER JOIN quiz_tag tag ON tag.id = tagging.quiz_tag_id
      WHERE tagging.quiz_id IN (${placeholders(quizIds)})
    `,
    quizIds,
  );

  return quizRows.map((row) => {
    const id = Number(row.id);
    return {
      id,
      slug: row.slug,
      category_id: Number(row.category_id),
      question: row.question,
      explanation: row.explanation,
      deleted: row.deleted_at !== null,
      choices: choiceRows
        .filter((choice) => Number(choice.quiz_id) === id)
        .map((choice) => ({
          choice_text: choice.choice_text,
          is_correct: Boolean(Number(choice.is_correct)),
        })),
      tags: tagRows.filter((tag) => Number(tag.quiz_id) === id).map((tag) => tag.slug),
    };
  });
}

async function findCategoryQuestions(
  connection: PoolConnection,
  categoryId: number,
): Promise<{ id: number; question: string }[]> {
  const [rows] = await connection.query<QuestionRow[]>(
    `
      SELECT id, question
      FROM quiz
      WHERE category_id = ?
        AND deleted_at IS NULL
    `,
    [categoryId],
  );
  return rows.map((row) => ({ id: Number(row.id), question: row.question }));
}

/**
 * 1日の上限に使う、直近24時間に AGENT_QUIZ_AUTHOR_ID で登録された問題の数。
 * 論理削除済みの行も数える（削除しても枠が戻らないようにする）。
 * 管理画面から運営者が手で登録した問題も同じ author_id なので含まれる。
 * アプリとDBの時計のずれを避けるため、時刻はDBの NOW() を基準にする
 */
async function countRecentAgentQuizzes(connection: PoolConnection): Promise<number> {
  const [rows] = await connection.query<CountRow[]>(
    `
      SELECT COUNT(*) AS count
      FROM quiz
      WHERE author_id = ?
        AND created_at >= NOW() - INTERVAL 24 HOUR
    `,
    [AGENT_QUIZ_AUTHOR_ID],
  );
  return Number(rows[0]?.count ?? 0);
}

async function insertAll(
  connection: PoolConnection,
  input: AgentQuizCreateInput,
  categoryId: number,
): Promise<AgentQuizRef[]> {
  const created: AgentQuizRef[] = [];

  for (const quiz of input.quizzes) {
    const [result] = await connection.query<ResultSetHeader>(
      `
        INSERT INTO quiz
          (slug, category_id, author_id, question, explanation)
        VALUES (?, ?, ?, ?, ?)
      `,
      [quiz.slug, categoryId, AGENT_QUIZ_AUTHOR_ID, quiz.question, quiz.explanation],
    );

    const quizId = Number(result.insertId);
    await insertQuizChoices(
      connection,
      quizId,
      quiz.choices.map((choice, i) => ({
        choice_text: choice.text,
        is_correct: choice.is_correct,
        display_order: i + 1,
      })),
    );
    if (quiz.tags.length > 0) {
      await insertQuizTaggings(connection, quizId, quiz.tags);
    }

    created.push({ slug: quiz.slug, id: quizId });
  }

  return created;
}

/**
 * ロックの中で行う処理。slug の衝突確認 → 問題文の重複確認 → 1日の上限 → 1つのトランザクションで全問を登録。
 * already_created の再送は上限より先に返すので、枠を使わない
 */
async function createWithinLock(
  connection: PoolConnection,
  input: AgentQuizCreateInput,
  categoryId: number,
): Promise<AgentQuizCreateOutcome> {
  const slugs = input.quizzes.map((quiz) => quiz.slug);

  const slugCheck = judgeSlugConflicts(input.quizzes, categoryId, await findQuizzesBySlug(connection, slugs));
  if (slugCheck.kind === 'already_created') return slugCheck;
  if (slugCheck.kind === 'conflict') return { kind: 'slug_conflict', conflicts: slugCheck.conflicts };

  const duplicates = findDuplicateQuestions(
    input.quizzes,
    await findCategoryQuestions(connection, categoryId),
  );
  if (duplicates.length > 0) return { kind: 'duplicate_question', duplicates };

  const dailyLimit = judgeDailyLimit(await countRecentAgentQuizzes(connection), input.quizzes.length);
  if (!dailyLimit.allowed) {
    return {
      kind: 'daily_limit_exceeded',
      limit: dailyLimit.limit,
      used: dailyLimit.used,
      requested: dailyLimit.requested,
    };
  }

  await connection.beginTransaction();
  let created: AgentQuizRef[];
  try {
    created = await insertAll(connection, input, categoryId);
    await connection.commit();
  } catch (error) {
    // ロールバックの失敗で元のエラーを隠さない
    await connection.rollback().catch((rollbackError: unknown) => {
      console.error('Failed to roll back agent quiz create.', describeDbError(rollbackError));
    });

    if (!isQuizSlugDuplicateError(error)) throw error;

    // ロックを通らない登録（管理画面など）と競合した。登録はせず、衝突の状態を調べ直して返す
    const recheck = judgeSlugConflicts(input.quizzes, categoryId, await findQuizzesBySlug(connection, slugs));
    if (recheck.kind === 'already_created') return recheck;
    return { kind: 'slug_conflict', conflicts: recheck.kind === 'conflict' ? recheck.conflicts : [] };
  }

  // 対策C: コミット後に読み直さず、トランザクションの中で得たIDから返す
  return { kind: 'created', quizzes: created };
}

/**
 * エージェントからの登録。カテゴリーとタグの存在、author_id を確かめてから
 * GET_LOCK で他の登録と順番に処理する。
 * 名前付きロックは接続に残るので、RELEASE_LOCK に失敗した接続や、途中で例外が出た接続はプールに戻さず破棄する
 */
export async function createAgentQuizzes(input: AgentQuizCreateInput): Promise<AgentQuizCreateOutcome> {
  const connection = await getMysqlPool().getConnection();
  let reusable = false;

  try {
    const categoryId = await findCategoryId(connection, input.category);
    if (categoryId === null) {
      reusable = true;
      return { kind: 'category_not_found' };
    }

    const tagSlugs = [...new Set(input.quizzes.flatMap((quiz) => quiz.tags))];
    const tagErrors = findUnknownTagErrors(input.quizzes, await findExistingTagSlugs(connection, tagSlugs));
    if (tagErrors.length > 0) {
      reusable = true;
      return { kind: 'unknown_tags', errors: tagErrors };
    }

    await assertAuthorIsActiveAdmin(connection, AGENT_QUIZ_AUTHOR_ID);

    const [lockRows] = await connection.query<RowDataPacket[]>('SELECT GET_LOCK(?, ?) AS acquired', [
      LOCK_NAME,
      LOCK_TIMEOUT_SECONDS,
    ]);
    if (Number(lockRows[0]?.acquired) !== 1) {
      reusable = true;
      return { kind: 'lock_timeout' };
    }

    let outcome: AgentQuizCreateOutcome;
    try {
      outcome = await createWithinLock(connection, input, categoryId);
    } finally {
      try {
        await connection.query('SELECT RELEASE_LOCK(?)', [LOCK_NAME]);
        reusable = true;
      } catch (error) {
        console.error('Failed to release agent quiz create lock.', describeDbError(error));
      }
    }
    return outcome;
  } catch (error) {
    reusable = false;
    throw error;
  } finally {
    if (reusable) {
      connection.release();
    } else {
      connection.destroy();
    }
  }
}
