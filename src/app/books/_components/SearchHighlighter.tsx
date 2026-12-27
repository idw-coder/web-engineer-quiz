'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { MIN_QUERY_LENGTH, SEARCH_SCROLL_KEY, SEARCH_TARGET_POSITION_KEY } from './BookSearchContext';
import { pinScroll } from './pinScroll';

/**
 * 本文から一致箇所を探す。
 *
 * パンくず・目次・前後の章リンクまで数えると、見えない一致に移動して画面が動かなくなるので、
 * 本文（.prose）だけを対象にし、閉じた details の中身も除く。
 */
function findTextRanges(root: Element, query: string): Range[] {
  const ranges: Range[] = [];
  const q = query.toLowerCase();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      const closedDetails = parent.closest('details:not([open])');
      if (closedDetails && !parent.closest('summary')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  let node: Text | null;
  while ((node = walker.nextNode() as Text | null)) {
    const text = node.textContent?.toLowerCase() || '';
    let startIndex = 0;
    for (;;) {
      const idx = text.indexOf(q, startIndex);
      if (idx === -1) break;
      const range = document.createRange();
      range.setStart(node, idx);
      range.setEnd(node, idx + query.length);
      ranges.push(range);
      startIndex = idx + 1;
    }
  }

  return ranges;
}

const supportsHighlight =
  typeof window !== 'undefined' && typeof CSS !== 'undefined' && 'highlights' in CSS;

function clearHighlights() {
  if (supportsHighlight) {
    CSS.highlights.delete('book-search');
    CSS.highlights.delete('book-search-current');
  }
}

function applyHighlightStyles(ranges: Range[], currentIdx: number) {
  if (!supportsHighlight || ranges.length === 0) {
    clearHighlights();
    return;
  }
  CSS.highlights.set('book-search', new Highlight(...ranges));
  CSS.highlights.set('book-search-current', new Highlight(ranges[currentIdx]));
}

function dispatchMatches(count: number, index: number) {
  document.dispatchEvent(new CustomEvent('book-search-matches', { detail: { count, index } }));
}

function scrollToRange(range: Range, behavior: ScrollBehavior = 'smooth') {
  range.startContainer.parentElement?.scrollIntoView({ behavior, block: 'center' });
}

export function SearchHighlighter() {
  const matchesRef = useRef<Range[]>([]);
  const indexRef = useRef(0);
  const lastQueryRef = useRef('');
  // 同じ検索語でも、検索結果から開き直したら一致箇所へ移動できるように、文字列ではなくオブジェクトで持つ
  const [request, setRequest] = useState({ query: '' });
  const pathname = usePathname();

  useEffect(() => {
    const onQuery = (e: Event) => {
      setRequest({ query: (e as CustomEvent<{ query: string }>).detail.query });
    };
    document.addEventListener('book-search-query', onQuery);
    return () => document.removeEventListener('book-search-query', onQuery);
  }, []);

  useEffect(() => {
    const reset = () => {
      matchesRef.current = [];
      indexRef.current = 0;
      clearHighlights();
      dispatchMatches(0, 0);
    };

    const { query } = request;
    if (!query || query.length < MIN_QUERY_LENGTH) {
      lastQueryRef.current = '';
      reset();
      return;
    }

    // 検索語を変えたときと、検索結果から章を開いたときだけ一致箇所へスクロールする。
    // 検索したまま「次の章」で読み進めたときに、毎回ページの途中へ飛ばされないようにするため
    const queryChanged = lastQueryRef.current !== query;
    lastQueryRef.current = query;

    let stopPinning = () => {};
    const timer = setTimeout(() => {
      const shouldScroll = queryChanged || sessionStorage.getItem(SEARCH_SCROLL_KEY) === '1';
      sessionStorage.removeItem(SEARCH_SCROLL_KEY);
      const requestedPosition = sessionStorage.getItem(SEARCH_TARGET_POSITION_KEY);
      sessionStorage.removeItem(SEARCH_TARGET_POSITION_KEY);

      // 本のトップページなど本文がないページでは、前のページの一致を残さない
      const body = document.querySelector('article .prose');
      if (!body) {
        reset();
        return;
      }

      const ranges = findTextRanges(body, query);
      const initialIndex =
        requestedPosition === 'last' && ranges.length > 0 ? ranges.length - 1 : 0;
      matchesRef.current = ranges;
      indexRef.current = initialIndex;
      applyHighlightStyles(ranges, initialIndex);
      dispatchMatches(ranges.length, initialIndex);

      if (shouldScroll && ranges.length > 0) {
        scrollToRange(ranges[initialIndex]);
        stopPinning = pinScroll(() => scrollToRange(ranges[initialIndex], 'instant'));
      }
    }, 50);
    return () => {
      clearTimeout(timer);
      stopPinning();
    };
  }, [request, pathname]);

  useEffect(() => {
    const onNav = (e: Event) => {
      const { direction } = (e as CustomEvent<{ direction: 'next' | 'prev' }>).detail;
      const ranges = matchesRef.current;
      const cur = indexRef.current;
      // 一致がない章や、端まで来たときは隣の一致章へ
      if (
        ranges.length === 0 ||
        (direction === 'next' && cur === ranges.length - 1) ||
        (direction === 'prev' && cur === 0)
      ) {
        document.dispatchEvent(
          new CustomEvent('book-search-boundary', { detail: { direction } }),
        );
        return;
      }
      const next = direction === 'next' ? cur + 1 : cur - 1;
      indexRef.current = next;
      applyHighlightStyles(ranges, next);
      dispatchMatches(ranges.length, next);
      scrollToRange(ranges[next]);
    };
    document.addEventListener('book-search-nav', onNav);
    return () => document.removeEventListener('book-search-nav', onNav);
  }, []);

  useEffect(() => {
    return () => clearHighlights();
  }, []);

  return null;
}
