import Link from 'next/link';
import { Metadata } from 'next';
import { ChevronRight, Search } from 'lucide-react';
import SearchClient from './SearchClient';
import { getAllBooks } from '@/lib/books';
import { searchBooks } from '@/lib/searchBooks';
import { getQuizCategories } from '@/lib/server/quizCategories';
import { searchQuizzes as searchQuizzesFromServer } from '@/lib/server/quizSearch';
import { getQuizTags } from '@/lib/server/quizTags';

import { serializeJsonLd } from '@/lib/jsonLd';
import { SITE_URL } from '@/lib/site';

interface Category {
  id: number;
  slug: string;
  category_name: string;
  quiz_count?: number;
}

interface Tag {
  id: number;
  slug: string;
  name: string;
  quiz_count?: number;
}

const EXCLUDED_SUGGESTED_TAG_SLUGS = new Set([
  'basic',
  'convenience',
  'error',
  'test-tag',
]);

function buildSuggestedKeywords(tags: Tag[]): string[] {
  return tags
    .filter((tag) => !EXCLUDED_SUGGESTED_TAG_SLUGS.has(tag.slug))
    .sort((a, b) => (b.quiz_count ?? 0) - (a.quiz_count ?? 0))
    .map((tag) => tag.name);
}

export interface SearchQuiz {
  id: number;
  slug: string;
  question: string;
  tags: Tag[];
  categoryId: number;
  categorySlug: string;
  categoryName: string;
}

async function getCategories(): Promise<Category[]> {
  const { categories } = await getQuizCategories();
  return categories;
}

async function getTags(): Promise<Tag[]> {
  const { tags } = await getQuizTags();
  return tags;
}

/**
 * 教科書検索はローカルのMDXなので落ちない。クイズ側だけが落ちたときに
 * 「0件」と出すと利用者は検索語が悪いと誤解するため、失敗したことを伝える。
 */
async function searchQuizzes(q: string): Promise<{ quizzes: SearchQuiz[]; failed: boolean }> {
  if (!q.trim()) return { quizzes: [], failed: false };

  try {
    const { quizzes } = await searchQuizzesFromServer({ q });
    return {
      quizzes: quizzes.map((quiz) => ({
        id: quiz.id,
        slug: quiz.slug,
        question: quiz.question,
        tags: quiz.tags,
        categoryId: quiz.category_id,
        categorySlug: quiz.category_slug ?? '',
        categoryName: quiz.category_name ?? '',
      })),
      failed: false,
    };
  } catch (error) {
    console.error('[search] Failed to search quizzes:', error);
    return { quizzes: [], failed: true };
  }
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}): Promise<Metadata> {
  const { q } = await searchParams;

  const title = q
    ? `「${q}」の検索結果 | ウェブエンジニア問題集`
    : '検索 | ウェブエンジニア問題集';
  const description = q
    ? `「${q}」に関連するクイズ・教科書の検索結果。4択クイズと技術書コンテンツを無料で学習できます。`
    : 'キーワードでクイズと教科書を横断検索。HTML、CSS、JavaScript、React など全カテゴリと教科書章から一括で探せます。';

  return {
    title,
    description,
    alternates: {
      canonical: '/search',
    },
    openGraph: {
      title,
      description,
      type: 'website',
      locale: 'ja_JP',
      url: `${SITE_URL}/search`,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    },
    robots: {
      index: true,
      follow: true,
    },
  };
}

function buildJsonLd(q?: string, resultCount?: number) {
  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'ホーム',
        item: SITE_URL,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: '検索',
        item: `${SITE_URL}/search`,
      },
    ],
  };

  const searchAction = {
    '@context': 'https://schema.org',
    '@type': 'SearchResultsPage',
    name: q ? `「${q}」の検索結果` : '検索',
    description: 'ウェブエンジニア問題集の横断検索（クイズ・教科書）',
    url: `${SITE_URL}/search${q ? `?q=${encodeURIComponent(q)}` : ''}`,
    ...(resultCount !== undefined && { numberOfItems: resultCount }),
    isPartOf: {
      '@type': 'WebSite',
      name: 'ウェブエンジニア問題集',
      url: SITE_URL,
      potentialAction: {
        '@type': 'SearchAction',
        target: {
          '@type': 'EntryPoint',
          urlTemplate: `${SITE_URL}/search?q={search_term_string}`,
        },
        'query-input': 'required name=search_term_string',
      },
    },
  };

  return [breadcrumb, searchAction];
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const trimmed = q?.trim() ?? '';
  const [categories, tags, quizSearch, bookResults] = await Promise.all([
    getCategories(),
    getTags(),
    searchQuizzes(trimmed),
    trimmed ? Promise.resolve(searchBooks(trimmed)) : Promise.resolve([]),
  ]);
  const { quizzes: quizResults, failed: quizSearchFailed } = quizSearch;
  const books = getAllBooks().map((b) => ({ bookSlug: b.bookSlug, title: b.title }));
  const suggestedKeywords = buildSuggestedKeywords(tags);
  const totalCount = quizResults.length + bookResults.length;
  const jsonLdList = buildJsonLd(trimmed || undefined, trimmed ? totalCount : undefined);

  return (
    <div className="max-w-4xl mx-auto px-4 py-2 md:py-4">
      {jsonLdList.map((jsonLd, i) => (
        <script
          key={i}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
        />
      ))}

      <nav aria-label="パンくずリスト" className="mb-6 text-sm">
        <ol className="flex items-center gap-1 text-muted-foreground">
          <li>
            <Link href="/" className="hover:text-foreground transition-colors">
              ホーム
            </Link>
          </li>
          <li>
            <ChevronRight className="size-3.5" />
          </li>
          <li className="text-foreground font-medium">検索</li>
        </ol>
      </nav>

      <section className="mb-10">
        <div className="text-center">
          <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-violet-100 dark:bg-violet-500/10">
            <Search className="size-7 text-violet-500" />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground md:text-3xl">
            クイズ・教科書を検索
          </h1>
          <div className="flex justify-center gap-1 mt-2.5 mb-3">
            <span className="w-5 h-1.5 rounded-full bg-red-400" />
            <span className="w-5 h-1.5 rounded-full bg-blue-400" />
            <span className="w-5 h-1.5 rounded-full bg-amber-400" />
            <span className="w-5 h-1.5 rounded-full bg-green-400" />
          </div>
          <p className="text-muted-foreground text-sm md:text-base">
            全{categories.length}カテゴリのクイズと、{books.length}冊の教科書から横断検索できます
          </p>
        </div>
      </section>

      <SearchClient
        initialQuizResults={quizResults}
        initialBookResults={bookResults}
        categories={categories}
        books={books}
        currentQuery={trimmed}
        suggestedKeywords={suggestedKeywords}
        quizSearchFailed={quizSearchFailed}
      />
    </div>
  );
}
