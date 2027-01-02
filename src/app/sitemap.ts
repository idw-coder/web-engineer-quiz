import { MetadataRoute } from "next";
import { getAllBooks, getChaptersByBook, getCheatsheetChapters } from "@/lib/books";
import { getQuizIdsByCategory } from "@/lib/server/quizApi";

import { SITE_URL } from '@/lib/site';

// クイズをDBから読むため、ビルド時プリレンダの対象から外す。
// 静的化されるとビルド環境（DBに届かない）の結果が固定され、クイズURLが永久に欠落する。
export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // 失敗したら、一部だけではなく、クイズのURLを全部除いて返す
  const quizCategories = await getQuizIdsByCategory().catch((error: unknown) => {
    console.error('Failed to fetch quizzes for sitemap:', error);
    return [];
  });

  const cheatsheetChapters = getCheatsheetChapters();
  const cheatsheetsLastModified = cheatsheetChapters.length
    ? new Date(
        Math.max(...cheatsheetChapters.map((chapter) => new Date(chapter.updated).getTime()))
      )
    : new Date();

  const staticPages: MetadataRoute.Sitemap = [
    {
      url: SITE_URL,
      lastModified: new Date(),
      changeFrequency: "daily",
      priority: 1,
    },
    {
      url: `${SITE_URL}/about`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.5,
    },
    // /about/tech は EntryGuard がクライアント側でトップへリダイレクトするため載せない。
    // sitemap に載せると、クローラーには本文のないURLを申告することになる。
    {
      url: `${SITE_URL}/search`,
      lastModified: new Date(),
      changeFrequency: "daily",
      priority: 0.7,
    },
    {
      url: `${SITE_URL}/cheatsheets`,
      lastModified: cheatsheetsLastModified,
      changeFrequency: "weekly",
      priority: 0.7,
    },
    {
      url: `${SITE_URL}/tech-blogs`,
      lastModified: new Date(),
      changeFrequency: "daily",
      priority: 0.5,
    },
  ];

  const categoryPages: MetadataRoute.Sitemap = quizCategories.map(({ slug }) => ({
    url: `${SITE_URL}/quiz/${slug}`,
    lastModified: new Date(),
    changeFrequency: "daily",
    priority: 0.8,
  }));

  const quizPages: MetadataRoute.Sitemap = quizCategories.flatMap(({ slug, quizIds }) =>
    quizIds.map((quizId) => ({
      url: `${SITE_URL}/quiz/${slug}/${quizId}`,
      lastModified: new Date(),
      changeFrequency: "weekly" as const,
      priority: 0.7,
    }))
  );

  const allBooks = getAllBooks();

  // 章の更新日時はVeliteビルド時に算出した実更新日時（git log / mtime）を使う。
  // 本ページは公開章の更新日時の最大値。
  const publicChaptersByBook = new Map(
    allBooks.map((book) => [
      book.bookSlug,
      getChaptersByBook(book.bookSlug).filter((chapter) => !chapter.draft),
    ])
  );
  const latestUpdated = (bookSlug: string): Date => {
    const timestamps = (publicChaptersByBook.get(bookSlug) ?? []).map((c) =>
      new Date(c.updated).getTime()
    );
    return timestamps.length > 0 ? new Date(Math.max(...timestamps)) : new Date();
  };

  const bookPages: MetadataRoute.Sitemap = [
    {
      url: `${SITE_URL}/books`,
      lastModified: new Date(
        Math.max(...allBooks.map((b) => latestUpdated(b.bookSlug).getTime()))
      ),
      changeFrequency: "weekly",
      priority: 0.7,
    },
    ...allBooks.map((book) => ({
      url: `${SITE_URL}/books/${book.bookSlug}`,
      lastModified: latestUpdated(book.bookSlug),
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
    ...allBooks.flatMap((book) =>
      (publicChaptersByBook.get(book.bookSlug) ?? []).map((chapter) => ({
        url: `${SITE_URL}/books/${book.bookSlug}/${chapter.chapterSlug}`,
        lastModified: new Date(chapter.updated),
        changeFrequency: "monthly" as const,
        priority: 0.6,
      }))
    ),
  ];

  return [...staticPages, ...bookPages, ...categoryPages, ...quizPages];
}
