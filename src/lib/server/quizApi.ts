import { BACKEND_URL } from '@/lib/server/backendUrl';

export interface QuizTag {
  id: number;
  slug: string;
  name: string;
}

export interface QuizTagWithCount extends QuizTag {
  quiz_count: number;
}

export interface QuizCategory {
  id: number;
  slug: string;
  category_name: string;
  description: string | null;
  display_order: number | null;
  quiz_count: number;
}

export interface QuizListItem {
  id: number;
  slug: string;
  question: string;
  createdAt: string;
  updatedAt: string;
  tags: QuizTag[];
}

export interface QuizSearchItem {
  id: number;
  slug: string;
  category_id: number;
  category_slug: string;
  category_name: string;
  question: string;
  tags: QuizTag[];
}

export interface QuizChoice {
  id: number;
  choice_text: string;
  is_correct: boolean;
  display_order?: number;
}

export interface QuizDetail {
  id: number;
  slug: string;
  category_id: number;
  question: string;
  explanation?: string;
  choices: QuizChoice[];
  tags: QuizTag[];
}

const request = (path: string) => fetch(`${BACKEND_URL}/api/quiz${path}`, { cache: 'no-store' });

async function readJson<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`Backend request failed: ${res.status} ${new URL(res.url).pathname}`);
  return (await res.json()) as T;
}

export const getQuizCategories = async () => readJson<QuizCategory[]>(await request('/categories'));

export const getQuizTags = async () => readJson<QuizTagWithCount[]>(await request('/tags'));

export async function getCategoryQuizzes(
  categoryId: number,
  filter: { q?: string; tagSlug?: string } = {},
): Promise<QuizListItem[]> {
  const params = new URLSearchParams();
  if (filter.q) params.set('q', filter.q);
  if (filter.tagSlug) params.set('tagSlug', filter.tagSlug);
  return readJson(await request(`/category/${categoryId}/quizzes?${params}`));
}

/** 問題文と解説文から探す。APIが受け付けるのは100文字までなので、長い検索語は先頭だけを使う */
export const searchQuizzes = async (q: string) =>
  readJson<QuizSearchItem[]>(await request(`/search?${new URLSearchParams({ q: q.slice(0, 100) })}`));

/** 存在しないIDや不正なIDは null。それ以外の失敗は例外のまま投げる */
export async function getQuizDetail(quizId: string): Promise<QuizDetail | null> {
  if (!/^[0-9]+$/.test(quizId)) return null;
  const res = await request(`/${quizId}`);
  return res.status === 404 ? null : readJson<QuizDetail>(res);
}
