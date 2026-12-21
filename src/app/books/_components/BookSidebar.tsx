'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronUp, ChevronDown, Menu, Search, X, BookOpen } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { useState, useRef, useEffect } from 'react';
import { useBookSearch } from './BookSearchContext';
import { BOOK_SEARCH_SUGGESTIONS } from '../_constants/searchSuggestions';
import { getChapterListLabel } from '@/lib/chapter-label';
import { BOOK_PARTS, getBookPartLabel, getChapterNavTitle, splitChapterTitle } from '../_constants/bookParts';

interface Chapter {
  title: string;
  order: number;
  chapterLabel?: string;
  bookSlug: string;
  chapterSlug: string;
  draft?: boolean;
}

interface BookSidebarProps {
  bookTitle: string;
  bookSlug: string;
  chapters: Chapter[];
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
    <div className="mb-3">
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

function SidebarContent({
  bookTitle,
  bookSlug,
  chapters,
  onNavigate,
}: BookSidebarProps & { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { results, isPending, markScrollOnNavigate } = useBookSearch();
  const activeItemRef = useRef<HTMLAnchorElement>(null);

  const isSearching = results !== null;
  const hasParts = BOOK_PARTS[bookSlug] !== undefined;
  // 検索中は、章順ではなく検索結果の順に並べる
  const visibleChapters = isSearching
    ? results.flatMap((r) => chapters.find((c) => c.chapterSlug === r.chapterSlug) ?? [])
    : chapters;
  const snippetMap = isSearching
    ? new Map(results.filter((r) => r.snippet).map((r) => [r.chapterSlug, r.snippet]))
    : null;

  // 章が多い本の後半を読んでいても、目次を開いたとき今の章が見えるようにする。
  // scrollIntoView はページ自体もスクロールさせるので、目次の枠だけを動かす
  useEffect(() => {
    const item = activeItemRef.current;
    const container = item?.closest<HTMLElement>('[data-sidebar-scroll]');
    if (!item || !container) return;
    const itemTop = item.getBoundingClientRect().top - container.getBoundingClientRect().top;
    if (itemTop < 0 || itemTop + item.offsetHeight > container.clientHeight) {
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
      {isSearching && results.length === 0 ? (
        <p className="px-2.5 py-2 text-xs text-gray-400">一致する章が見つかりませんでした</p>
      ) : (
        <p className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-gray-400">
          <BookOpen className="h-3.5 w-3.5" />
          {isSearching
            ? `検索結果 ${results.length}章（全${chapters.length}章中）`
            : `本の目次（全${chapters.length}章）`}
        </p>
      )}
      <ol className="flex flex-col gap-0.5">
        {visibleChapters.map((chapter, i) => {
          const href = `/books/${bookSlug}/${chapter.chapterSlug}`;
          const isActive = pathname === href;
          const snippet = snippetMap?.get(chapter.chapterSlug);
          // グループ見出しは、検索で絞り込んでいないときだけ出す
          const partLabel = hasParts && !isSearching ? getBookPartLabel(bookSlug, chapter.order) : undefined;
          const prevPartLabel =
            i > 0 && partLabel ? getBookPartLabel(bookSlug, visibleChapters[i - 1].order) : undefined;
          const showPart = partLabel !== undefined && partLabel !== prevPartLabel;
          // 長い題名は目次では前半だけ見せる。リンクの文言は題名全体のまま残す
          const navTitle = getChapterNavTitle(bookSlug, chapter.chapterSlug);
          const { short, rest } = navTitle
            ? { short: navTitle, rest: `（${chapter.title}）` }
            : hasParts
              ? splitChapterTitle(chapter.title)
              : { short: chapter.title, rest: '' };
          return (
            <li key={chapter.chapterSlug}>
              {showPart && (
                <p className={cn('px-2.5 pb-1 text-xs font-bold text-gray-500', i > 0 ? 'mt-3 border-t border-gray-100 pt-3' : 'pt-1')}>
                  {partLabel}
                </p>
              )}
              <Link
                ref={isActive ? activeItemRef : undefined}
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
                  <span className="mt-0.5 min-w-4 shrink-0 text-right font-mono text-xs text-gray-400">
                    {getChapterListLabel(chapter)}
                  </span>
                  <span className="line-clamp-2">
                    {short}
                    {rest && <span className="sr-only">{rest}</span>}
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
        <SheetContent side="left" className="w-72 p-0">
          <SheetHeader className="border-b">
            <SheetTitle className="text-sm">本の目次</SheetTitle>
          </SheetHeader>
          <div data-sidebar-scroll className="overflow-y-auto p-4">
            <SidebarContent {...props} onNavigate={() => setOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
