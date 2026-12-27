'use client';

import { useEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { BOOK_SEARCH_PARAM } from '@/lib/bookSearchHref';
import { useBookSearch } from './BookSearchContext';

/**
 * サイト内検索から渡された検索語で、本の中の検索を始める。
 *
 * SearchHighlighter がイベントを受け取れるように、layout ではその後ろに置く。
 */
export function SearchFromUrl() {
  const { startFromLink } = useBookSearch();
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams().get(BOOK_SEARCH_PARAM);

  useEffect(() => {
    if (!query) return;
    startFromLink(query);
    // 検索を消したあとの再読み込みで復活しないように、また同じ結果をもう一度開けるように、URLからは外す。
    // history.replaceState は初回表示だと Next.js の準備より先に走り、戻るボタンが効かなくなるので使わない
    router.replace(pathname, { scroll: false });
  }, [query, startFromLink, router, pathname]);

  return null;
}
