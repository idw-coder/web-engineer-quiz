import { getListings } from './listings';
import { getCategories, getTags, normalize, resolveTags } from './quiz';

export const MAX_SEARCH_LENGTH = 100;

/** ひらがなをカタカナにそろえ、「こんてな」でも「コンテナ」を見つける（MySQL と同じ） */
const toSearchText = (text: string) => normalize(text).replace(/[\u3041-\u3096]/g, (char) => String.fromCharCode(char.charCodeAt(0) + 0x60));

/** 問題文か解説文に検索語を含むクイズを、番号順に返す */
export async function searchQuizzes(q: string) {
  const word = toSearchText(q);
  const [categories, tags] = await Promise.all([getCategories(), getTags()]);
  const found = await Promise.all(categories.map(async (category) => (await getListings(category.id))
    .filter((row) => toSearchText(`${row.question}\n${row.explanationText}`).includes(word))
    .map((row) => ({
      id: row.id, slug: row.slug,
      category_id: category.id, category_slug: category.slug, category_name: category.category_name,
      question: row.question, tags: resolveTags(row.tagIds, tags),
    }))));
  return found.flat().sort((a, b) => a.id - b.id);
}
