import { cache } from 'react';

import { getCategoriesWithCount, getCategoriesWithListings, getTagsWithCount } from './catalog';
import * as quiz from './quiz';
import * as search from './search';

/** ページから読むための入り口。generateMetadata とページが同じデータを読むので、1回の表示の中で使い回す */
export const getQuizCategories = cache(getCategoriesWithCount);
export const getQuizTags = cache(getTagsWithCount);

/** sitemap 用。カテゴリーの slug と、その問題の番号 */
export const getQuizIdsByCategory = async () =>
  (await getCategoriesWithListings()).map(({ category, rows }) => ({ slug: category.slug, quizIds: rows.map((row) => row.id) }));

const getFilteredQuizzes = cache((categoryId: number, q?: string, tagSlug?: string) => quiz.getCategoryQuizzes(categoryId, { q, tagSlug }));
export const getCategoryQuizzes = (categoryId: number, { q, tagSlug }: { q?: string; tagSlug?: string } = {}) => getFilteredQuizzes(categoryId, q, tagSlug);

/** 問題文と解説文から探す。長い検索語は、APIの上限と同じ100文字までを使う */
export const searchQuizzes = (q: string) => search.searchQuizzes(q.slice(0, search.MAX_SEARCH_LENGTH));

/** 存在しないIDや不正なIDは null。それ以外の失敗は例外のまま投げる */
export const getQuizDetail = cache(async (quizId: string) => {
  if (!/^[0-9]+$/.test(quizId)) return null;
  try {
    return await quiz.getQuiz(Number(quizId));
  } catch (error) {
    if (error instanceof quiz.QuizError && error.kind === 'not_found') return null;
    throw error;
  }
});

export type QuizCategory = Awaited<ReturnType<typeof getCategoriesWithCount>>[number];
export type QuizTagWithCount = Awaited<ReturnType<typeof getTagsWithCount>>[number];
export type QuizListItem = Awaited<ReturnType<typeof quiz.getCategoryQuizzes>>[number];
export type QuizSearchItem = Awaited<ReturnType<typeof search.searchQuizzes>>[number];
export type QuizDetail = Awaited<ReturnType<typeof quiz.getQuiz>>;
export type { Choice as QuizChoice, Tag as QuizTag } from './quiz';
