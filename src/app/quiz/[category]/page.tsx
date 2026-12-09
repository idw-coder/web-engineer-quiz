import { SectionHeading } from '@/components/SectionHeading';
import { Card, CardContent } from '@/components/ui/card';
import { getBookTheme } from '@/lib/book-theme';
import { getBookForCategory, getChaptersByBook } from '@/lib/books';
import { getCategoryTheme } from '@/lib/categoryTheme';
import { resolveQuizOrigin } from '@/lib/quizOrigin';
import { getQuizCategories } from '@/lib/server/quizCategories';
import { getQuizCategoryQuizzes } from '@/lib/server/quizCategoryQuizzes';
import { getQuizTagsByCategory } from '@/lib/server/quizCategoryTags';
import {
  ArrowLeft,
  BookOpenCheck,
  ChevronRight,
  HelpCircle,
  Lightbulb,
  Target,
  Users,
} from 'lucide-react';
import { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import PracticePanel from './PracticePanel';
import QuizListClient from './QuizListClient';
import { getCategorySeoContent, type CategorySeoContent } from './categoryContent';
import { getSectionTags } from './sectionTagMap';

import { SITE_URL } from '@/lib/site';

export interface Tag {
  id: number;
  slug: string;
  name: string;
}

export interface Quiz {
  id: number;
  slug: string;
  question: string;
  createdAt?: string;
  updatedAt?: string;
  tags: Tag[];
}

interface Category {
  id: number;
  slug: string;
  category_name: string;
  description?: string | null;
}

/**
 * カテゴリが引けないとページの骨格が作れないので、失敗は握りつぶさず error.tsx に投げる。
 * 「見つからない」(null) と「取得できなかった」(throw) は利用者への説明が違う。
 */
async function getCategory(categorySlug: string): Promise<Category | null> {
  const { categories } = await getQuizCategories();
  return categories.find((c) => c.slug === categorySlug) || null;
}

/**
 * 問題一覧だけが落ちた場合はページ全体を潰さず、一覧の枠内にエラーと再読み込みを出す。
 * 空配列を返すだけだと「該当する問題がありません」と表示され、障害に気づけない。
 */
async function getQuizzes(
  categoryId: number,
  q?: string,
  tagSlug?: string,
): Promise<{ quizzes: Quiz[]; failed: boolean }> {
  try {
    const { quizzes } = await getQuizCategoryQuizzes(categoryId, { q, tagSlug });
    return { quizzes, failed: false };
  } catch (error) {
    console.error('Failed to fetch quizzes:', error);
    return { quizzes: [], failed: true };
  }
}

async function getTagsByCategory(categoryId: number): Promise<Tag[]> {
  try {
    const { tags } = await getQuizTagsByCategory(categoryId);
    return tags;
  } catch (error) {
    console.error('Failed to fetch tags:', error);
    return [];
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ category: string }>;
}): Promise<Metadata> {
  const { category: categorySlug } = await params;
  // メタデータの失敗でページ本体まで落とさない
  const category = await getCategory(categorySlug).catch(() => null);

  if (!category) {
    return { title: 'カテゴリが見つかりません' };
  }

  // 「◯◯ クイズ」「◯◯ 問題」の両方で検索されるので、title に両方の語を入れる。
  // 以前の後半はサイト名（ウェブエンジニア問題集）で、「問題集」が2回並ぶだけだった。
  const title = `${category.category_name} 問題集｜解説つきの無料4択クイズ`;
  const description = category.description
    ? `${category.category_name}の問題集。${category.description} 無料で学べる4択クイズ形式。`
    : `${category.category_name}に関する4択クイズ問題集。基礎から実践まで無料で学べます。`;

  return {
    title,
    description,
    alternates: {
      canonical: `/quiz/${categorySlug}`,
    },
    openGraph: {
      title,
      description,
      type: 'website',
      locale: 'ja_JP',
      url: `${SITE_URL}/quiz/${categorySlug}`,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    },
    keywords: [
      category.category_name,
      `${category.category_name} クイズ`,
      `${category.category_name} 問題`,
      'ウェブ開発',
      '学習',
      '無料',
    ],
  };
}

function buildJsonLd(
  category: Category,
  quizzes: Quiz[],
  categorySlug: string,
  seoContent: CategorySeoContent | null,
) {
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
        name: `${category.category_name} 問題集`,
        item: `${SITE_URL}/quiz/${categorySlug}`,
      },
    ],
  };

  const quizPage = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `${category.category_name} 問題集`,
    description: category.description || `${category.category_name}に関するクイズ問題集`,
    url: `${SITE_URL}/quiz/${categorySlug}`,
    numberOfItems: quizzes.length,
    isPartOf: {
      '@type': 'WebSite',
      name: 'ウェブエンジニア問題集',
      url: SITE_URL,
    },
  };

  const jsonLdList: Record<string, unknown>[] = [breadcrumb, quizPage];

  if (seoContent && seoContent.faqs.length > 0) {
    jsonLdList.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: seoContent.faqs.map((faq) => ({
        '@type': 'Question',
        name: faq.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: faq.answer,
        },
      })),
    });
  }

  return jsonLdList;
}

export default async function CategoryQuizPage({
  params,
  searchParams,
}: {
  params: Promise<{ category: string }>;
  searchParams: Promise<{ q?: string; tagSlug?: string; from?: string }>;
}) {
  const { category: categorySlug } = await params;
  const { q, tagSlug, from } = await searchParams;
  const origin = resolveQuizOrigin(from);

  const category = await getCategory(categorySlug);

  // 存在しないカテゴリは404で返す（表示は not-found.tsx）。
  // 200で「見つかりません」を返すと、検索エンジンがソフト404として扱う。
  // DB障害のときは getCategory が例外を投げるので、ここには来ない。
  if (!category) {
    notFound();
  }

  // 一覧の検索（q・tagSlug）で絞っていても、演習の進捗と出題はカテゴリー全体の問題で行う
  const isFiltered = Boolean(q || tagSlug);
  const [{ quizzes, failed: quizzesFailed }, tags, allQuizzesResult] = await Promise.all([
    getQuizzes(category.id, q, tagSlug),
    getTagsByCategory(category.id),
    isFiltered ? getQuizzes(category.id) : null,
  ]);
  const { quizzes: practiceQuizzes, failed: practiceQuizzesFailed } = allQuizzesResult ?? {
    quizzes,
    failed: quizzesFailed,
  };

  // 取得に失敗したときに 0 と出すと「問題が無いカテゴリ」に見えてしまう
  const quizCountLabel = quizzesFailed ? '—' : String(quizzes.length);
  const seoContent = getCategorySeoContent(categorySlug);
  const jsonLdList = buildJsonLd(category, quizzes, categorySlug, seoContent);
  const sectionTags = getSectionTags(categorySlug);
  const theme = getCategoryTheme(categorySlug);
  const relatedBook = getBookForCategory(categorySlug);
  const relatedBookChapterCount = relatedBook ? getChaptersByBook(relatedBook.bookSlug).length : 0;
  const relatedBookTheme = relatedBook ? getBookTheme(relatedBook.bookSlug) : null;
  const contentShell = 'mx-auto max-w-6xl px-4 sm:px-6';

  return (
    <div className="overflow-x-hidden py-2 text-ink md:py-4">
      {/* 構造化データ */}
      {jsonLdList.map((jsonLd, i) => (
        <script
          key={i}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      ))}

      {/* 教科書から来た場合は読んでいた章に戻れるようにする */}
      {origin && (
        <div className={`${contentShell} mb-3`}>
          <Link
            href={origin.href}
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 transition-colors hover:bg-amber-100"
          >
            <ArrowLeft className="size-3.5 shrink-0" />
            {origin.title}
          </Link>
        </div>
      )}

      {/* パンくずリスト */}
      <nav aria-label="パンくずリスト" className={`${contentShell} mb-4 text-sm sm:mb-6`}>
        <ol className="flex items-center gap-1 text-muted-foreground">
          <li>
            <Link href="/" className="hover:text-foreground transition-colors">
              ホーム
            </Link>
          </li>
          <li>
            <ChevronRight className="size-3.5" />
          </li>
          <li className="text-foreground font-medium">{category.category_name} 問題集</li>
        </ol>
      </nav>

      {/* 見出し。毎日開く画面なので、開いてすぐ演習に入れるよう小さくしている */}
      <header className={`${contentShell} mb-5`}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-bold text-ink-muted">
              {theme.label} / 全{quizCountLabel}問
            </p>
            <h1 className="mt-1 text-2xl font-black leading-tight text-ink sm:text-3xl">
              {category.category_name} 問題集
            </h1>
            {category.description && (
              <p className="mt-2 max-w-2xl text-sm leading-7 text-ink-body [overflow-wrap:anywhere]">
                {category.description}
              </p>
            )}
          </div>
          {relatedBook && relatedBookTheme && (
            <Link
              href={`/books/${relatedBook.bookSlug}`}
              className={`group flex shrink-0 items-center gap-2 rounded-lg border border-black/10 ${relatedBookTheme.cardBg} px-3 py-2 transition-colors hover:bg-white sm:max-w-xs`}
            >
              <BookOpenCheck className={`size-4 shrink-0 ${relatedBookTheme.badgeText}`} />
              <span className="min-w-0">
                <span className="block text-[10px] font-bold text-muted-foreground">
                  教科書・全{relatedBookChapterCount}章
                </span>
                <span className="line-clamp-1 text-xs font-bold text-foreground">
                  {relatedBook.title}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </Link>
          )}
        </div>
      </header>

      {/* 演習 */}
      <div className={`${contentShell} mb-10`}>
        {practiceQuizzesFailed ? (
          <p className="rounded-lg border border-cream-line bg-white p-4 text-sm text-ink-body">
            問題を読み込めませんでした。時間をおいて再読み込みしてください。
          </p>
        ) : (
          <PracticePanel
            categoryId={category.id}
            categorySlug={category.slug}
            quizzes={practiceQuizzes}
            sectionTags={sectionTags}
          />
        )}
      </div>

      {/* 問題一覧。閉じていてもHTMLに一覧とリンクが入るよう、JSで描画せず details で畳む */}
      <section id="quiz-list" className={`${contentShell} mb-10 scroll-mt-28`}>
        <details
          open={isFiltered}
          className="group rounded-lg border border-cream-line bg-white [&_summary::-webkit-details-marker]:hidden"
        >
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 text-sm font-bold text-ink">
            <h2>
              {category.category_name}の問題一覧
              <span className="ml-2 text-xs font-normal text-ink-muted">全{quizCountLabel}問</span>
            </h2>
            <ChevronRight className="size-4 shrink-0 text-ink-muted transition-transform group-open:rotate-90" />
          </summary>
          <div className="border-t border-cream-line p-3 sm:p-4">
            <QuizListClient
              initialQuizzes={quizzes}
              tags={tags}
              categoryId={category.id}
              categorySlug={categorySlug}
              currentQuery={q}
              currentTagSlug={tagSlug}
              sectionTags={sectionTags}
              originParam={origin ? from : undefined}
              loadError={quizzesFailed}
            />
          </div>
        </details>
      </section>

      {/* カテゴリ概要（SEOコンテンツ） */}
      {seoContent && (
        <section className={`${contentShell} mb-10`}>
          <Card className="border-primary/10 bg-gradient-to-br from-primary/[0.03] to-transparent">
            <CardContent className="pt-6 space-y-4">
              <div className="flex items-start gap-3">
                <Lightbulb className="size-5 text-primary mt-0.5 shrink-0" />
                <div>
                  <h2 className="text-lg font-bold text-foreground mb-2">
                    {category.category_name}とは
                  </h2>
                  <p className="text-muted-foreground leading-relaxed text-sm">
                    {seoContent.overview}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Target className="size-5 text-primary mt-0.5 shrink-0" />
                <div>
                  <h3 className="text-base font-bold text-foreground mb-1">
                    なぜ{category.category_name}を学ぶべきか
                  </h3>
                  <p className="text-muted-foreground leading-relaxed text-sm">
                    {seoContent.whyLearn}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </section>
      )}

      {/* 出題トピック */}
      {seoContent && (
        <section className={`${contentShell} mb-10`}>
          <SectionHeading
            size="sm"
            center={false}
            className="mb-4"
            icon={<BookOpenCheck className="size-5 text-primary" />}
          >
            出題トピック
          </SectionHeading>
          <div className="grid gap-3 sm:grid-cols-2">
            {seoContent.topics.map((topic) => {
              return (
                <div
                  key={topic.title}
                  className="rounded-md bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 shadow-sm p-4"
                >
                  <h3 className="text-sm font-bold text-foreground mb-1">{topic.title}</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {topic.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 対象者 */}
      {seoContent && (
        <section className={`${contentShell} mb-10`}>
          <SectionHeading
            size="sm"
            center={false}
            className="mb-4"
            icon={<Users className="size-5 text-primary" />}
          >
            こんな方におすすめ
          </SectionHeading>
          <ul className="grid gap-2 sm:grid-cols-2">
            {seoContent.targetAudience.map((audience, i) => {
              const dotColors = [
                'bg-red-400',
                'bg-blue-400',
                'bg-amber-400',
                'bg-green-400',
                'bg-purple-400',
                'bg-cyan-400',
              ];
              return (
                <li
                  key={audience}
                  className="flex items-center gap-3 rounded-md bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 shadow-sm px-4 py-3 text-sm text-foreground"
                >
                  <span
                    className={`size-2 rounded-full ${dotColors[i % dotColors.length]} shrink-0`}
                  />
                  {audience}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* よくある質問（FAQ） */}
      {seoContent && seoContent.faqs.length > 0 && (
        <section className={`${contentShell} mb-10`}>
          <SectionHeading
            size="sm"
            center={false}
            className="mb-4"
            icon={<HelpCircle className="size-5 text-primary" />}
          >
            {category.category_name}に関するよくある質問
          </SectionHeading>
          <div className="space-y-3">
            {seoContent.faqs.map((faq) => (
              <details
                key={faq.question}
                className="group rounded-md bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 shadow-sm overflow-hidden"
              >
                <summary className="flex cursor-pointer items-center justify-between gap-2 p-4 text-sm font-semibold text-foreground [&::-webkit-details-marker]:hidden">
                  <span>{faq.question}</span>
                  <ChevronRight className="size-4 text-muted-foreground transition-transform group-open:rotate-90 shrink-0" />
                </summary>
                <div className="px-4 pb-4 text-sm text-muted-foreground leading-relaxed border-t border-gray-100 dark:border-gray-800 pt-3">
                  {faq.answer}
                </div>
              </details>
            ))}
          </div>
        </section>
      )}

      {/* 関連カテゴリ */}
      {seoContent && seoContent.relatedCategories.length > 0 && (
        <section className={`${contentShell} mb-4`}>
          <SectionHeading size="sm" center={false} className="mb-4">
            関連する問題集
          </SectionHeading>
          <div className="grid gap-3 sm:grid-cols-3">
            {seoContent.relatedCategories.map((related) => {
              return (
                <Link key={related.slug} href={`/quiz/${related.slug}`} className="group">
                  <div className="flex items-center rounded-md bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 shadow-sm pr-3 group-hover:shadow-lg group-hover:-translate-y-0.5 transition-all duration-200">
                    <span className="flex-1 font-bold text-sm text-foreground py-3 pl-4 truncate">
                      {related.name}
                    </span>
                    <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary group-hover:scale-110 transition-transform duration-200">
                      <ChevronRight className="size-4 text-white" />
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
