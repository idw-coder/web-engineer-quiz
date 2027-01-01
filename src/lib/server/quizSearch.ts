import type { RowDataPacket } from 'mysql2';

import { getMysqlPool } from '@/lib/server/mysql';

interface QuizSearchRow extends RowDataPacket {
  id: number;
  slug: string;
  category_id: number;
  category_slug: string | null;
  category_name: string | null;
  question: string;
}

interface QuizTagRow extends RowDataPacket {
  quiz_id: number;
  id: number;
  slug: string;
  name: string;
}

export interface QuizSearchTag {
  id: number;
  slug: string;
  name: string;
}

export interface QuizSearchItem {
  id: number;
  slug: string;
  category_id: number;
  category_slug: string | null;
  category_name: string | null;
  question: string;
  tags: QuizSearchTag[];
}

export interface QuizSearchParams {
  q?: string;
  categoryId?: string;
  tagSlug?: string;
}

export interface QuizSearchResult {
  quizzes: QuizSearchItem[];
  source: 'db';
}

export class QuizSearchParamsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QuizSearchParamsError';
  }
}

function parseCategoryId(categoryId: string | undefined): number | null {
  if (!categoryId) return null;

  const parsed = Number(categoryId);
  if (!Number.isFinite(parsed)) {
    throw new QuizSearchParamsError('Invalid categoryId');
  }

  return parsed;
}

async function getSearchFromDb(params: QuizSearchParams): Promise<QuizSearchItem[]> {
  const categoryId = parseCategoryId(params.categoryId);
  const joinValues: Array<number | string> = [];
  const conditionValues: Array<number | string> = [];
  const joins: string[] = [
    'LEFT JOIN quiz_category category ON category.id = quiz.category_id',
  ];
  const conditions: string[] = ['quiz.deleted_at IS NULL'];

  if (categoryId !== null) {
    conditions.push('quiz.category_id = ?');
    conditionValues.push(categoryId);
  }

  if (params.tagSlug) {
    joins.push('INNER JOIN quiz_tagging filter_tagging ON filter_tagging.quiz_id = quiz.id');
    joins.push('INNER JOIN quiz_tag filter_tag ON filter_tag.id = filter_tagging.quiz_tag_id AND filter_tag.slug = ?');
    joinValues.push(params.tagSlug);
  }

  if (params.q) {
    conditions.push('(quiz.question LIKE ? OR quiz.explanation LIKE ?)');
    conditionValues.push(`%${params.q}%`, `%${params.q}%`);
  }

  const [rows] = await getMysqlPool().query<QuizSearchRow[]>(
    `
      SELECT
        quiz.id,
        quiz.slug,
        quiz.category_id,
        category.slug AS category_slug,
        category.category_name,
        quiz.question
      FROM quiz
      ${joins.join('\n')}
      WHERE ${conditions.join(' AND ')}
      ORDER BY quiz.id ASC
    `,
    [...joinValues, ...conditionValues],
  );

  const quizIds = rows.map((row) => Number(row.id));
  const tagsByQuizId = new Map<number, QuizSearchTag[]>();

  if (quizIds.length > 0) {
    const [tagRows] = await getMysqlPool().query<QuizTagRow[]>(
      `
        SELECT
          tagging.quiz_id,
          tag.id,
          tag.slug,
          tag.name
        FROM quiz_tagging tagging
        INNER JOIN quiz_tag tag ON tag.id = tagging.quiz_tag_id
        WHERE tagging.quiz_id IN (${quizIds.map(() => '?').join(', ')})
        ORDER BY tagging.quiz_id ASC, tag.slug ASC
      `,
      quizIds,
    );

    for (const tagRow of tagRows) {
      const quizId = Number(tagRow.quiz_id);
      const tags = tagsByQuizId.get(quizId) ?? [];
      tags.push({
        id: Number(tagRow.id),
        slug: tagRow.slug,
        name: tagRow.name,
      });
      tagsByQuizId.set(quizId, tags);
    }
  }

  return rows.map((row) => {
    const quizId = Number(row.id);
    return {
      id: quizId,
      slug: row.slug,
      category_id: Number(row.category_id),
      category_slug: row.category_slug,
      category_name: row.category_name,
      question: row.question,
      tags: tagsByQuizId.get(quizId) ?? [],
    };
  });
}

export async function searchQuizzes(params: QuizSearchParams): Promise<QuizSearchResult> {
  try {
    return {
      quizzes: await getSearchFromDb(params),
      source: 'db',
    };
  } catch (error) {
    if (error instanceof QuizSearchParamsError) {
      throw error;
    }

    console.error('Failed to search quizzes from DB.', error);
    throw error;
  }
}
