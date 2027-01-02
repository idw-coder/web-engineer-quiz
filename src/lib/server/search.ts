import { isThrottled } from './db';
import { type Category, type Listing, QuizError, getTags, normalize, queryPk, resolveTags } from './quiz';

export const MAX_SEARCH_LENGTH = 100;
export const SEARCH_TTL_MS = 5 * 60_000;
export const SEARCH_RETRY_MS = 60_000;

/** ひらがなをカタカナにそろえ、「こんてな」でも「コンテナ」を見つける（MySQL と同じ） */
const toSearchText = (text: string) => normalize(text).replace(/[\u3041-\u3096]/g, (char) => String.fromCharCode(char.charCodeAt(0) + 0x60));

const toResult = (row: Listing, category: Category, tags: Awaited<ReturnType<typeof getTags>>) => ({
  id: row.id, slug: row.slug,
  category_id: category.id, category_slug: category.slug, category_name: category.category_name,
  question: row.question, tags: resolveTags(row.tagIds, tags),
});
interface Entry { text: string; result: ReturnType<typeof toResult> }

let cache: { at: number; entries: Entry[] } | undefined;
let loading: Promise<Entry[]> | undefined;
let retryAt = 0;

/** 一覧の行は、1回の結果整合の読み込みで約25使う。強い整合で読むと倍になり、固定した量（毎秒20）を大きく超える */
async function load(): Promise<Entry[]> {
  const [categories, tags] = await Promise.all([queryPk<Category>('CATEGORY', false), getTags()]);
  const entries = await Promise.all(categories.filter((category) => !category.deletedAt).map(async (category) =>
    (await queryPk<Listing>(`CATQUIZ#${category.id}`, false)).map((row) => ({
      text: toSearchText(`${row.question}\n${row.explanationText}`), result: toResult(row, category, tags),
    }))));
  return entries.flat().sort((a, b) => a.result.id - b.result.id);
}

/**
 * 全問をメモリに5分だけ持つ。同時に来た検索は、1回の読み込みを共有する。
 * 読み込みの上限を超えたら、1分間は読み直さない。続けて読むと、クイズの表示まで断られるため
 */
async function getEntries(now: number): Promise<Entry[]> {
  if (cache && now - cache.at < SEARCH_TTL_MS) return cache.entries;
  if (now >= retryAt) {
    try {
      loading ??= load().finally(() => { loading = undefined; });
      const entries = await loading;
      cache = { at: now, entries };
      return entries;
    } catch (error) {
      if (!isThrottled(error)) throw error;
      retryAt = now + SEARCH_RETRY_MS;
    }
  }
  if (!cache) throw new QuizError('busy');
  return cache.entries;
}

/** 問題文か解説文に検索語を含むクイズを、番号順に返す */
export async function searchQuizzes(q: string, now = Date.now()) {
  const word = toSearchText(q);
  return (await getEntries(now)).filter(({ text }) => text.includes(word)).map(({ result }) => result);
}
