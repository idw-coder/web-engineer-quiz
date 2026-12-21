'use server';

import { getChaptersByBook } from '@/lib/books';
import { getChapterNavTitle } from '../_constants/bookParts';

export interface InBookSearchResult {
  chapterSlug: string;
  title: string;
  order: number;
  snippet: string;
}

export async function searchInBook(
  bookSlug: string,
  query: string,
): Promise<InBookSearchResult[]> {
  const q = query.trim().toLowerCase();
  if (!q || q.length < 2) return [];

  const chapters = getChaptersByBook(bookSlug);
  // タイトルか説明文に一致した章を、本文だけに一致した章より先に返す
  const primary: InBookSearchResult[] = [];
  const bodyOnly: InBookSearchResult[] = [];

  for (const chapter of chapters) {
    const titleMatch = [chapter.title, getChapterNavTitle(bookSlug, chapter.chapterSlug)].some((t) =>
      t?.toLowerCase().includes(q),
    );
    const descMatch = chapter.description?.toLowerCase().includes(q);

    // body はコンパイル済み JS なので使わない（jsx・className などが全章に一致する）
    const bodyMatch = chapter.searchText.toLowerCase().includes(q);

    if (titleMatch || descMatch || bodyMatch) {
      const snippet = titleMatch
        ? ''
        : descMatch
          ? chapter.description || ''
          : '本文に一致';
      (titleMatch || descMatch ? primary : bodyOnly).push({
        chapterSlug: chapter.chapterSlug,
        title: chapter.title,
        order: chapter.order,
        snippet,
      });
    }
  }

  return [...primary, ...bodyOnly];
}
