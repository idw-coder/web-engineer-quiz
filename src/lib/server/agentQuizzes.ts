import type { RowDataPacket } from 'mysql2';

import { isTiptapDoc } from '@/lib/quizContent';
import { getMysqlPool } from '@/lib/server/mysql';

interface AgentCategoryRow extends RowDataPacket {
  id: number;
  slug: string;
  category_name: string;
}

interface AgentQuizRow extends RowDataPacket {
  id: number;
  slug: string;
  question: string;
  explanation: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface AgentChoiceRow extends RowDataPacket {
  quiz_id: number;
  id: number;
  choice_text: string;
  is_correct: number | boolean;
  display_order: number | null;
}

interface AgentTagRow extends RowDataPacket {
  quiz_id: number;
  slug: string;
  name: string;
}

export interface AgentQuizCategory {
  id: number;
  slug: string;
  name: string;
}

export interface AgentQuizChoice {
  id: number;
  choice_text: string;
  is_correct: boolean;
  display_order: number | null;
}

export interface AgentQuizTag {
  slug: string;
  name: string;
}

export interface AgentQuiz {
  id: number;
  slug: string;
  question: string;
  /** 問題文は画面でもそのまま文字列として表示している */
  question_format: 'plain_text';
  choices: AgentQuizChoice[];
  correct_choice_ids: number[];
  explanation: string | null;
  /** tiptap_json は管理画面のエディタが保存する `{ "type": "doc", ... }` の文字列 */
  explanation_format: 'tiptap_json' | 'plain_text' | null;
  tags: AgentQuizTag[];
  created_at: string;
  updated_at: string;
}

function serializeTimestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function getExplanationFormat(explanation: string | null): AgentQuiz['explanation_format'] {
  if (explanation === null) return null;
  return isTiptapDoc(explanation) ? 'tiptap_json' : 'plain_text';
}

export async function findAgentQuizCategory(slug: string): Promise<AgentQuizCategory | null> {
  const [rows] = await getMysqlPool().query<AgentCategoryRow[]>(
    `
      SELECT id, slug, category_name
      FROM quiz_category
      WHERE slug = ?
        AND deleted_at IS NULL
      LIMIT 1
    `,
    [slug],
  );

  const row = rows[0];
  if (!row) return null;

  return { id: Number(row.id), slug: row.slug, name: row.category_name };
}

/**
 * カテゴリー内の論理削除されていないクイズを、ID の昇順で afterId より後から最大 limit 件返す。
 * hasMore は、この後にまだクイズがあるかどうか。
 */
export async function listAgentQuizzes(
  categoryId: number,
  afterId: number,
  limit: number,
): Promise<{ quizzes: AgentQuiz[]; hasMore: boolean }> {
  const pool = getMysqlPool();
  const [quizRows] = await pool.query<AgentQuizRow[]>(
    `
      SELECT id, slug, question, explanation, created_at, updated_at
      FROM quiz
      WHERE category_id = ?
        AND deleted_at IS NULL
        AND id > ?
      ORDER BY id ASC
      LIMIT ?
    `,
    [categoryId, afterId, limit + 1],
  );

  const hasMore = quizRows.length > limit;
  const pageRows = quizRows.slice(0, limit);
  const quizIds = pageRows.map((row) => Number(row.id));

  const choicesByQuizId = new Map<number, AgentQuizChoice[]>();
  const tagsByQuizId = new Map<number, AgentQuizTag[]>();

  if (quizIds.length > 0) {
    const placeholders = quizIds.map(() => '?').join(', ');

    const [choiceRows] = await pool.query<AgentChoiceRow[]>(
      `
        SELECT quiz_id, id, choice_text, is_correct, display_order
        FROM quiz_choice
        WHERE quiz_id IN (${placeholders})
        ORDER BY quiz_id ASC, COALESCE(display_order, 0) ASC, id ASC
      `,
      quizIds,
    );

    for (const row of choiceRows) {
      const quizId = Number(row.quiz_id);
      const choices = choicesByQuizId.get(quizId) ?? [];
      choices.push({
        id: Number(row.id),
        choice_text: row.choice_text,
        is_correct: Boolean(Number(row.is_correct)),
        display_order: row.display_order != null ? Number(row.display_order) : null,
      });
      choicesByQuizId.set(quizId, choices);
    }

    const [tagRows] = await pool.query<AgentTagRow[]>(
      `
        SELECT tagging.quiz_id, tag.slug, tag.name
        FROM quiz_tagging tagging
        INNER JOIN quiz_tag tag ON tag.id = tagging.quiz_tag_id
        WHERE tagging.quiz_id IN (${placeholders})
        ORDER BY tagging.quiz_id ASC, tag.slug ASC
      `,
      quizIds,
    );

    for (const row of tagRows) {
      const quizId = Number(row.quiz_id);
      const tags = tagsByQuizId.get(quizId) ?? [];
      tags.push({ slug: row.slug, name: row.name });
      tagsByQuizId.set(quizId, tags);
    }
  }

  const quizzes = pageRows.map((row): AgentQuiz => {
    const quizId = Number(row.id);
    const choices = choicesByQuizId.get(quizId) ?? [];

    return {
      id: quizId,
      slug: row.slug,
      question: row.question,
      question_format: 'plain_text',
      choices,
      correct_choice_ids: choices.filter((choice) => choice.is_correct).map((choice) => choice.id),
      explanation: row.explanation,
      explanation_format: getExplanationFormat(row.explanation),
      tags: tagsByQuizId.get(quizId) ?? [],
      created_at: serializeTimestamp(row.created_at),
      updated_at: serializeTimestamp(row.updated_at),
    };
  });

  return { quizzes, hasMore };
}
