import { SectionHeading } from '@/components/SectionHeading';
import { TechBlogCard } from '@/components/TechBlogCard';
import { Button } from '@/components/ui/button';
import { groupRecentArticles, type TechBlogArticle } from '@/lib/techBlogFeed';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';

interface TechBlogSectionProps {
  articles: TechBlogArticle[];
  now: number;
}

/** トップページ用。直近の記事がなければ欄ごと出さない。 */
export function TechBlogSection({ articles: allArticles, now }: TechBlogSectionProps) {
  const articles = groupRecentArticles(allArticles, now)
    .flatMap((group) => group.articles)
    .slice(0, 4);
  if (articles.length === 0) return null;

  return (
    <section id="tech-blogs" className="mb-10 md:mb-20">
      <SectionHeading
        variant="frame"
        className="mb-6"
        subtitle="最新技術のキャッチアップに、現場の記事をどうぞ。"
      >
        企業テックブログの新着
      </SectionHeading>
      <div className="grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-4">
        {articles.map((article) => (
          <TechBlogCard key={article.url} article={article} now={now} />
        ))}
      </div>
      <div className="mt-6 text-center">
        <Button
          variant="outline"
          className="rounded-full border-brand-blue/25 bg-white px-6 font-bold text-brand-blue shadow-[0_10px_24px_rgba(9,103,201,0.08)]"
          size="sm"
          asChild
        >
          <Link href="/tech-blogs" className="inline-flex items-center gap-1 text-xs font-semibold">
            もっと見る
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </section>
  );
}
