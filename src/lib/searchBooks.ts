import { getAllBooks, getChaptersByBook } from '@/lib/books';

export interface SearchBookHit {
  kind: 'book';
  bookSlug: string;
  bookTitle: string;
  description: string;
}

export interface SearchChapterHit {
  kind: 'chapter';
  bookSlug: string;
  chapterSlug: string;
  bookTitle: string;
  title: string;
  description?: string;
  /** 本文に検索語があるか。あるときだけ、開いた先で一致箇所へ移動できる */
  bodyMatch: boolean;
}

export type SearchBookResult = SearchBookHit | SearchChapterHit;

function matches(text: string | undefined, query: string): boolean {
  if (!text) return false;
  return text.toLowerCase().includes(query);
}

/** 本文だけに一致した章を返す上限。よく出る語で一覧が長くなりすぎないようにする */
const MAX_BODY_ONLY_RESULTS = 30;

/**
 * 書籍・章をキーワードで検索する。
 * 題名・説明文・slugに一致した章を先に、本文だけに一致した章をその後に返す。
 */
export function searchBooks(query: string): SearchBookResult[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const results: SearchBookResult[] = [];
  const bodyOnly: SearchChapterHit[] = [];

  for (const book of getAllBooks()) {
    if (matches(book.title, q) || matches(book.description, q)) {
      results.push({
        kind: 'book',
        bookSlug: book.bookSlug,
        bookTitle: book.title,
        description: book.description,
      });
    }

    for (const chapter of getChaptersByBook(book.bookSlug)) {
      // 1文字の検索語は本文のほぼ全章に一致するので、本文は2文字以上で探す
      const bodyMatch = q.length >= 2 && matches(chapter.searchText, q);
      const hit: SearchChapterHit = {
        kind: 'chapter',
        bookSlug: book.bookSlug,
        chapterSlug: chapter.chapterSlug,
        bookTitle: book.title,
        title: chapter.title,
        description: chapter.description,
        bodyMatch,
      };
      if (
        matches(chapter.title, q) ||
        matches(chapter.description, q) ||
        matches(chapter.chapterSlug, q)
      ) {
        results.push(hit);
      } else if (bodyMatch) {
        bodyOnly.push(hit);
      }
    }
  }

  return [...results, ...bodyOnly.slice(0, MAX_BODY_ONLY_RESULTS)];
}
