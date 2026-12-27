'use client';

import { usePathname, useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from 'react';
import { searchInBook, type InBookSearchResult } from '../_actions/searchInBook';

/** 章を移動した直後に、一致箇所までスクロールしてよいかを SearchHighlighter に伝える */
export const SEARCH_SCROLL_KEY = 'book-search-scroll';
/** 一致章を移動したとき、移動先で先頭・末尾どちらの一致から始めるか */
export const SEARCH_TARGET_POSITION_KEY = 'book-search-target-position';

export const MIN_QUERY_LENGTH = 2;

type Direction = 'next' | 'prev';

interface BookSearchState {
  query: string;
  results: InBookSearchResult[] | null;
  isPending: boolean;
  /** 今のページの一致数と、選択中の位置 */
  matchInfo: { count: number; index: number };
  /** 一致章の中で今の章が何番目か。一致章でなければ null */
  chapterPosition: { index: number; total: number } | null;
  changeQuery: (value: string) => void;
  /** サイト内検索から章を開いたとき、その検索語で検索を始めて一致箇所へ移動する */
  startFromLink: (value: string) => void;
  clear: () => void;
  navigate: (direction: Direction) => void;
  /** 検索中に結果の章を開くとき、移動先で一致箇所までスクロールさせる */
  markScrollOnNavigate: () => void;
}

const BookSearchContext = createContext<BookSearchState | null>(null);

export function useBookSearch() {
  const value = useContext(BookSearchContext);
  if (!value) throw new Error('useBookSearch must be used within BookSearchProvider');
  return value;
}

/**
 * 本内検索の状態。
 *
 * 以前は検索欄の部品が状態を持っていたため、スマホで章を開いてシートが閉じると
 * 検索語も結果も消え、本文のハイライトだけが残っていた。layout 直下で持ち、
 * デスクトップのサイドバー・スマホのシート・検索バーで共有する。
 */
export function BookSearchProvider({ bookSlug, children }: { bookSlug: string; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<InBookSearchResult[] | null>(null);
  const [matchInfo, setMatchInfo] = useState({ count: 0, index: 0 });
  const [isPending, startTransition] = useTransition();
  const timerRef = useRef<ReturnType<typeof setTimeout>>(null);
  // 古い検索のレスポンスが後から届いて、新しい結果を上書きしないようにする
  const requestIdRef = useRef(0);

  const dispatchQuery = (value: string) =>
    document.dispatchEvent(new CustomEvent('book-search-query', { detail: { query: value } }));

  const clear = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    requestIdRef.current += 1;
    setQuery('');
    setResults(null);
    dispatchQuery('');
  }, []);

  const runSearch = useCallback(
    (trimmed: string) => {
      const requestId = ++requestIdRef.current;
      dispatchQuery(trimmed);
      startTransition(async () => {
        const next = await searchInBook(bookSlug, trimmed);
        if (requestId === requestIdRef.current) setResults(next);
      });
    },
    [bookSlug],
  );

  const changeQuery = useCallback(
    (value: string) => {
      setQuery(value);
      if (timerRef.current) clearTimeout(timerRef.current);
      const trimmed = value.trim();
      if (trimmed.length < MIN_QUERY_LENGTH) {
        requestIdRef.current += 1;
        setResults(null);
        dispatchQuery('');
        return;
      }
      timerRef.current = setTimeout(() => runSearch(trimmed), 300);
    },
    [runSearch],
  );

  const startFromLink = useCallback(
    (value: string) => {
      const trimmed = value.trim();
      if (trimmed.length < MIN_QUERY_LENGTH) return;
      if (timerRef.current) clearTimeout(timerRef.current);
      setQuery(trimmed);
      sessionStorage.setItem(SEARCH_SCROLL_KEY, '1');
      runSearch(trimmed);
    },
    [runSearch],
  );

  const currentChapterSlug = pathname.split('/').pop();
  const currentResultIndex =
    results?.findIndex((result) => result.chapterSlug === currentChapterSlug) ?? -1;
  const chapterPosition =
    results && currentResultIndex >= 0
      ? { index: currentResultIndex, total: results.length }
      : null;

  const navigate = useCallback((direction: Direction) => {
    document.dispatchEvent(new CustomEvent('book-search-nav', { detail: { direction } }));
  }, []);

  const markScrollOnNavigate = useCallback(() => {
    if (results) sessionStorage.setItem(SEARCH_SCROLL_KEY, '1');
  }, [results]);

  useEffect(() => {
    const onMatches = (e: Event) => {
      setMatchInfo((e as CustomEvent<{ count: number; index: number }>).detail);
    };
    // ページ内の一致を端まで進んだら、検索結果の並びで隣の一致章へ移る
    const onBoundary = (e: Event) => {
      if (!results || results.length === 0) return;
      const { direction } = (e as CustomEvent<{ direction: Direction }>).detail;
      const baseIndex =
        currentResultIndex === -1 ? (direction === 'next' ? -1 : 0) : currentResultIndex;
      const targetIndex =
        direction === 'next'
          ? (baseIndex + 1) % results.length
          : (baseIndex - 1 + results.length) % results.length;
      const target = results[targetIndex];
      if (!target || target.chapterSlug === currentChapterSlug) return;

      sessionStorage.setItem(SEARCH_TARGET_POSITION_KEY, direction === 'next' ? 'first' : 'last');
      sessionStorage.setItem(SEARCH_SCROLL_KEY, '1');
      router.push(`/books/${bookSlug}/${target.chapterSlug}`);
    };
    document.addEventListener('book-search-matches', onMatches);
    document.addEventListener('book-search-boundary', onBoundary);
    return () => {
      document.removeEventListener('book-search-matches', onMatches);
      document.removeEventListener('book-search-boundary', onBoundary);
    };
  }, [bookSlug, currentChapterSlug, currentResultIndex, results, router]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <BookSearchContext.Provider
      value={{
        query,
        results,
        isPending,
        matchInfo,
        chapterPosition,
        changeQuery,
        startFromLink,
        clear,
        navigate,
        markScrollOnNavigate,
      }}
    >
      {children}
    </BookSearchContext.Provider>
  );
}
