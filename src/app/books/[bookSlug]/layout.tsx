import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getBook, getChaptersByBook } from "@/lib/books";
import {
  BookSidebarDesktop,
  BookSidebarMobile,
} from "../_components/BookSidebar";
import { BookSearchProvider } from "../_components/BookSearchContext";
import { BOOK_INDEX } from "../_constants/bookIndex";
import { SearchFromUrl } from "../_components/SearchFromUrl";
import { SearchHighlighter } from "../_components/SearchHighlighter";

interface BookLayoutProps {
  children: React.ReactNode;
  params: Promise<{ bookSlug: string }>;
}

export default async function BookLayout({
  children,
  params,
}: BookLayoutProps) {
  const { bookSlug } = await params;
  const book = getBook(bookSlug);
  if (!book) notFound();

  const chapters = getChaptersByBook(bookSlug);
  const sidebarChapters = chapters.map((c) => ({
    title: c.title,
    order: c.order,
    chapterLabel: c.chapterLabel,
    bookSlug: c.bookSlug,
    chapterSlug: c.chapterSlug,
    draft: c.draft,
  }));

  // 見出しの文言を id に直して渡す。見つからない見出しは章の先頭を開く
  const index = BOOK_INDEX[book.bookSlug]?.map((group) => ({
    label: group.label,
    items: group.items.map(({ label, chapter, heading }) => ({
      label,
      chapterSlug: chapter,
      headingId: heading
        ? chapters.find((c) => c.chapterSlug === chapter)?.toc.find((t) => t.text === heading)?.id
        : undefined,
    })),
  }));

  return (
    <BookSearchProvider bookSlug={book.bookSlug}>
      <div className="max-w-6xl mx-auto px-4 md:px-6">
        <div className="flex gap-8 py-6 md:py-10">
          <BookSidebarDesktop
            bookTitle={book.title}
            bookSlug={book.bookSlug}
            chapters={sidebarChapters}
            index={index}
          />
          <div className="min-w-0 flex-1">{children}</div>
        </div>
        <BookSidebarMobile
          bookTitle={book.title}
          bookSlug={book.bookSlug}
          chapters={sidebarChapters}
          index={index}
        />
        <SearchHighlighter />
        <Suspense fallback={null}>
          <SearchFromUrl />
        </Suspense>
      </div>
    </BookSearchProvider>
  );
}
