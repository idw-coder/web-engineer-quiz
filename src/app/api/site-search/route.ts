import { NextRequest, NextResponse } from 'next/server';

import { getAllBooks } from '@/lib/books';
import { searchBooks } from '@/lib/searchBooks';
import { getQuizCategories, searchQuizzes } from '@/lib/server/quizApi';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get('q')?.trim() ?? '';

  if (!q) {
    return NextResponse.json({
      categories: await getQuizCategories(),
      books: getAllBooks().map((book) => ({
        bookSlug: book.bookSlug,
        title: book.title,
        description: book.description,
      })),
    });
  }

  // クイズの検索だけが失敗したときも、教科書の結果は返す
  const quizzes = await searchQuizzes(q).catch((error: unknown) => {
    console.error('[site-search] Failed to search quizzes:', error);
    return null;
  });

  return NextResponse.json({
    bookResults: searchBooks(q).slice(0, 8),
    quizSearchFailed: quizzes === null,
    quizResults: (quizzes ?? []).slice(0, 8).map((quiz) => ({
      id: quiz.id,
      slug: quiz.slug,
      question: quiz.question,
      categoryId: quiz.category_id,
      categorySlug: quiz.category_slug,
      categoryName: quiz.category_name,
      tags: quiz.tags,
    })),
  });
}
