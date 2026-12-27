import type { SearchBookResult } from './searchBooks';

/** サイト内検索から章を開くとき、検索語を渡すクエリパラメータ */
export const BOOK_SEARCH_PARAM = 'q';

/** 検索結果のリンク先。本文に一致した章には検索語を付け、開いた先で一致箇所まで移動させる */
export function getBookSearchHref(item: SearchBookResult, query: string): string {
  if (item.kind === 'book') return `/books/${item.bookSlug}`;
  const path = `/books/${item.bookSlug}/${item.chapterSlug}`;
  const q = query.trim();
  return q && item.bodyMatch ? `${path}?${BOOK_SEARCH_PARAM}=${encodeURIComponent(q)}` : path;
}
