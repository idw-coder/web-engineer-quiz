'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronUp, ChevronDown, Menu, Search, X, BookOpen } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { useState, useRef, useEffect, type RefObject } from 'react';
import { useBookSearch } from './BookSearchContext';
import { BOOK_SEARCH_SUGGESTIONS } from '../_constants/searchSuggestions';
import { getChapterListLabel } from '@/lib/chapter-label';
import { getChapterNavTitle } from '../_constants/bookIndex';

interface Chapter {
  title: string;
  order: number;
  chapterLabel?: string;
  bookSlug: string;
  chapterSlug: string;
  draft?: boolean;
}

interface IndexItem {
  label: string;
  chapterSlug: string;
  headingId?: string;
}

interface IndexGroup {
  label: string;
  items: IndexItem[];
}

interface BookSidebarProps {
  bookTitle: string;
  bookSlug: string;
  chapters: Chapter[];
  /** サービス名で引く目次。無い本は章の一覧を出す */
  index?: IndexGroup[];
}

function SearchMatchNav({ className }: { className?: string }) {
  const { results, matchInfo, chapterPosition, navigate } = useBookSearch();
  // 今の章に一致がなくても、一致章が1つでもあれば次の章へ進めるようにする
  if (!results || results.length === 0) return null;
  return (
    <div className={cn('flex items-center gap-1.5 text-xs text-gray-500', className)}>
      <span>
        ページ内{' '}
        <span className="tabular-nums">
          {matchInfo.count > 0 ? `${matchInfo.index + 1}/${matchInfo.count}` : '0件'}
        </span>
      </span>
      {chapterPosition && chapterPosition.total > 1 && (
        <span>
          ・一致章{' '}
          <span className="tabular-nums">
            {chapterPosition.index + 1}/{chapterPosition.total}
          </span>
        </span>
      )}
      <button
        type="button"
        onClick={() => navigate('prev')}
        className="flex size-7 items-center justify-center rounded hover:bg-gray-100"
        aria-label="前の一致箇所。ページ先頭では前の一致章へ移動"
      >
        <ChevronUp className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => navigate('next')}
        className="flex size-7 items-center justify-center rounded hover:bg-gray-100"
        aria-label="次の一致箇所。ページ末尾では次の一致章へ移動"
      >
        <ChevronDown className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function SidebarSearch({ bookSlug }: { bookSlug: string }) {
  const { query, isPending, changeQuery, clear, navigate } = useBookSearch();
  const [isFocused, setIsFocused] = useState(false);
  const suggestions = BOOK_SEARCH_SUGGESTIONS[bookSlug] ?? [];
  const trimmedLength = query.trim().length;
  const showSuggestions = isFocused && trimmedLength === 0 && suggestions.length > 0;

  return (
    // 目次を下まで送っても検索できるように、枠の上端に残す
    <div className="sticky top-0 z-10 mb-1 bg-white pb-2">
      <div className="relative">
        <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400" />
        <input
          type="search"
          enterKeyHint="search"
          value={query}
          aria-label="この本の中を検索"
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          onChange={(e) => changeQuery(e.target.value)}
          onKeyDown={(e) => {
            // 日本語の変換を確定する Enter では動かさない
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              navigate(e.shiftKey ? 'prev' : 'next');
            } else if (e.key === 'Escape') {
              clear();
            }
          }}
          placeholder="この本の中を検索…"
          className={cn(
            // iOS は 16px 未満の入力欄にフォーカスすると画面を拡大するので、スマホでは 16px にする
            'w-full rounded-md border border-gray-200 bg-gray-50 py-1.5 pl-7 pr-7 text-base lg:text-xs',
            '[&::-webkit-search-cancel-button]:appearance-none',
            'placeholder:text-gray-400 focus:border-primary/40 focus:bg-white focus:outline-none focus:ring-1 focus:ring-primary/20',
            isPending && 'opacity-70',
          )}
        />
        {query && (
          <button
            type="button"
            aria-label="検索条件をクリア"
            onClick={clear}
            className="absolute right-1 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded text-gray-400 hover:text-gray-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {trimmedLength === 1 && (
        <p className="mt-1.5 text-xs text-gray-400">2文字以上で検索します</p>
      )}
      {showSuggestions && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {suggestions.map((term) => (
            <button
              key={term}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setIsFocused(false);
                changeQuery(term);
              }}
              className={cn(
                'rounded-full border border-gray-200 bg-white px-2 py-0.5 text-[11px] text-gray-600 transition-colors',
                'hover:border-primary/30 hover:bg-primary/5 hover:text-primary',
              )}
            >
              {term}
            </button>
          ))}
        </div>
      )}
      <SearchMatchNav className="mt-1.5" />
    </div>
  );
}

/** 今の章の項目のうち、読んでいる見出しに当たるものを返す */
function useActiveIndexItem(index: IndexGroup[] | undefined, chapterSlug: string | undefined) {
  const [headingId, setHeadingId] = useState<string | null>(null);
  // 同じ見出しを指す項目が複数あるとき（GuardDuty と Macie など）、押したほうを光らせる
  const [clicked, setClicked] = useState<IndexItem | null>(null);

  useEffect(() => {
    const ids = new Set(
      index?.flatMap((g) => g.items).flatMap((i) => (i.chapterSlug === chapterSlug && i.headingId ? [i.headingId] : [])),
    );
    const headings = [...ids].flatMap((id) => document.getElementById(id) ?? []);
    // 画面の上から30%の線を最後に通り過ぎた見出しを選ぶ。上へ戻ったときは手前の見出しに戻し、
    // 最初の見出しより上では null にする
    const observer = new IntersectionObserver(
      () => {
        const line = window.innerHeight * 0.3;
        let current: { id: string; top: number } | null = null;
        for (const el of headings) {
          const { top } = el.getBoundingClientRect();
          if (top <= line && (!current || top > current.top)) current = { id: el.id, top };
        }
        setHeadingId(current?.id ?? null);
      },
      { rootMargin: '0px 0px -70% 0px' },
    );
    headings.forEach((el) => observer.observe(el));
    return () => {
      observer.disconnect();
      setHeadingId(null);
    };
  }, [index, chapterSlug]);

  const items = index?.flatMap((g) => g.items).filter((i) => i.chapterSlug === chapterSlug) ?? [];
  const active =
    clicked && items.includes(clicked) && clicked.headingId === (headingId ?? undefined)
      ? clicked
      : (items.find((i) => i.headingId === (headingId ?? undefined)) ?? items[0]);
  return { active, setClicked };
}

function BookIndexList({
  bookSlug,
  groups,
  active,
  activeItemRef,
  onSelect,
}: {
  bookSlug: string;
  groups: IndexGroup[];
  active: IndexItem | undefined;
  activeItemRef: RefObject<HTMLAnchorElement | null>;
  onSelect: (item: IndexItem) => void;
}) {
  return groups.map((group, i) => (
    <section key={group.label} className={cn(i > 0 && 'mt-2 border-t border-gray-100 pt-2')}>
      <p className="px-2 py-1 text-xs font-bold text-gray-900">{group.label}</p>
      <ul aria-label={group.label}>
        {group.items.map((item) => {
          const isActive = item === active;
          return (
            <li key={item.label}>
              <Link
                ref={isActive ? activeItemRef : undefined}
                href={`/books/${bookSlug}/${item.chapterSlug}${item.headingId ? `#${item.headingId}` : ''}`}
                aria-current={isActive ? 'location' : undefined}
                onClick={() => onSelect(item)}
                className={cn(
                  // 指で押すスマホでは行を高くする
                  'block rounded-xs px-2 py-2.5 text-sm leading-5 transition-colors lg:py-1 lg:text-[13px]',
                  isActive
                    ? 'bg-primary/10 font-medium text-primary'
                    : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
                )}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  ));
}

function SidebarContent({
  bookTitle,
  bookSlug,
  chapters,
  index,
  onNavigate,
}: BookSidebarProps & { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { query, results, isPending, markScrollOnNavigate } = useBookSearch();
  const { active, setClicked } = useActiveIndexItem(index, pathname.split('/')[3]);
  const activeItemRef = useRef<HTMLAnchorElement>(null);

  const isSearching = results !== null;
  const q = query.trim().toLowerCase();
  // 目次の名前は手元にあるので、1文字目からその場で絞る
  const visibleIndex = index?.flatMap((group) => {
    const items = q ? group.items.filter((i) => i.label.toLowerCase().includes(q)) : group.items;
    return items.length > 0 ? [{ ...group, items }] : [];
  });
  const showChapters = !index || isSearching;
  // 検索中は、章順ではなく検索結果の順に並べる
  const visibleChapters = isSearching
    ? results.flatMap((r) => chapters.find((c) => c.chapterSlug === r.chapterSlug) ?? [])
    : chapters;
  const snippetMap = isSearching && !index
    ? new Map(results.filter((r) => r.snippet).map((r) => [r.chapterSlug, r.snippet]))
    : null;

  // 章が多い本の後半を読んでいても、目次を開いたとき今の章が見えるようにする。
  // scrollIntoView はページ自体もスクロールさせるので、目次の枠だけを動かす
  useEffect(() => {
    const item = activeItemRef.current;
    const container = item?.closest<HTMLElement>('[data-sidebar-scroll]');
    if (!item || !container) return;
    const itemTop = item.getBoundingClientRect().top - container.getBoundingClientRect().top;
    // 上端に残る検索欄の下に隠れた項目も、見えていないものとして扱う
    if (itemTop < 48 || itemTop + item.offsetHeight > container.clientHeight) {
      container.scrollTop += itemTop - container.clientHeight / 2 + item.offsetHeight / 2;
    }
  }, [pathname]);

  return (
    <nav aria-label="本の目次" className="flex flex-col">
      <Link
        href={`/books/${bookSlug}`}
        className="mb-4 text-sm font-bold text-gray-900 hover:text-primary transition-colors line-clamp-2"
        onClick={onNavigate}
      >
        {bookTitle}
      </Link>
      <SidebarSearch bookSlug={bookSlug} />
      <p aria-live="polite" className="sr-only">
        {isSearching && !isPending ? `${results.length}章が一致しました` : ''}
      </p>
      {visibleIndex && (
        <BookIndexList
          bookSlug={bookSlug}
          groups={visibleIndex}
          active={active}
          activeItemRef={activeItemRef}
          onSelect={(item) => {
            setClicked(item);
            onNavigate?.();
          }}
        />
      )}
      {isSearching && results.length === 0
        ? !visibleIndex?.length && (
            <p className="px-2.5 py-2 text-xs text-gray-500">一致する章が見つかりませんでした</p>
          )
        : showChapters && (
            <p
              className={cn(
                'mb-1.5 flex items-center gap-1.5 text-xs font-bold text-gray-500',
                visibleIndex?.length && 'mt-3 border-t border-gray-100 pt-3',
              )}
            >
              <BookOpen className="h-3.5 w-3.5" />
              {!isSearching
                ? `本の目次（全${chapters.length}章）`
                : index
                  ? `「${query.trim()}」が出てくる章（${results.length}）`
                  : `検索結果 ${results.length}章（全${chapters.length}章中）`}
            </p>
          )}
      {showChapters && (
      <ol className="flex flex-col gap-0.5">
        {visibleChapters.map((chapter) => {
          const href = `/books/${bookSlug}/${chapter.chapterSlug}`;
          const isActive = pathname === href;
          const snippet = snippetMap?.get(chapter.chapterSlug);
          const navTitle = getChapterNavTitle(bookSlug, chapter.chapterSlug);
          return (
            <li key={chapter.chapterSlug}>
              <Link
                ref={isActive && !index ? activeItemRef : undefined}
                href={href}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => {
                  markScrollOnNavigate();
                  onNavigate?.();
                }}
                className={cn(
                  'flex flex-col gap-0.5 rounded-xs px-2.5 py-2 text-sm transition-colors',
                  isActive
                    ? 'bg-primary/10 text-primary font-medium'
                    : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
                )}
              >
                <span className="flex items-start gap-2.5">
                  {!index && (
                    <span className="mt-0.5 min-w-4 shrink-0 text-right font-mono text-xs text-gray-400">
                      {getChapterListLabel(chapter)}
                    </span>
                  )}
                  <span className="line-clamp-2">
                    {navTitle ?? chapter.title}
                    {chapter.draft && (
                      <span className="ml-1.5 inline-block rounded-full bg-gray-200 px-1.5 py-px align-middle text-[10px] font-medium text-gray-500">
                        執筆中
                      </span>
                    )}
                  </span>
                </span>
                {snippet && (
                  <span className="ml-6.5 w-fit rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                    {snippet}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ol>
      )}
    </nav>
  );
}

export function BookSidebarDesktop(props: BookSidebarProps) {
  return (
    <aside className="hidden lg:block w-64 shrink-0">
      <div
        data-sidebar-scroll
        className="sticky top-[7.5rem] max-h-[calc(100vh-8rem)] overflow-y-auto pr-4 pb-8"
      >
        <SidebarContent {...props} />
      </div>
    </aside>
  );
}

export function BookSidebarMobile(props: BookSidebarProps) {
  const [open, setOpen] = useState(false);
  const { query, results, clear } = useBookSearch();

  return (
    <div className="lg:hidden">
      {/* 章を開くとシートが閉じるので、検索中は件数と移動ボタンを画面下に残す */}
      {results !== null && !open && (
        <div className="fixed bottom-4 left-4 right-20 z-40 flex h-12 items-center gap-1 rounded-full border border-gray-200 bg-white pl-4 pr-1 shadow-lg">
          <span className="min-w-0 flex-1 truncate text-xs font-bold text-gray-700">
            「{query.trim()}」
          </span>
          {results.length === 0 ? (
            <span className="shrink-0 text-xs text-gray-500">一致なし</span>
          ) : (
            <SearchMatchNav className="shrink-0" />
          )}
          <button
            type="button"
            aria-label="検索を終了"
            onClick={clear}
            className="flex size-9 shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <button className="fixed bottom-4 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-primary text-white shadow-lg hover:bg-primary/90 transition-colors">
            <Menu className="h-5 w-5" />
            <span className="sr-only">本の目次を開く</span>
          </button>
        </SheetTrigger>
        <SheetContent
          side="left"
          className="w-72 p-0 outline-none"
          // 既定では検索欄にフォーカスが当たり、スマホでキーボードが開くので、シート本体に当てる
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus({ preventScroll: true });
          }}
        >
          <SheetHeader className="border-b">
            <SheetTitle className="text-sm">本の目次</SheetTitle>
          </SheetHeader>
          <div data-sidebar-scroll className="min-h-0 flex-1 overflow-y-auto p-4">
            <SidebarContent {...props} onNavigate={() => setOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
