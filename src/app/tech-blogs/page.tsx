import { SectionHeading } from '@/components/SectionHeading';
import { TechBlogCard } from '@/components/TechBlogCard';
import { getTechBlogArticles } from '@/lib/server/techBlogArticles';
import { SITE_URL } from '@/lib/site';
import { groupRecentArticles } from '@/lib/techBlogFeed';
import type { Metadata } from 'next';

// ビルド時の取得結果や「39分前」の表示がHTMLに固定されないよう、アクセスごとに描画する。
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '企業テックブログの新着記事',
  description: '企業のテックブログに直近1週間で公開された記事を、日付ごとにまとめています。',
  alternates: { canonical: '/tech-blogs' },
  openGraph: {
    title: '企業テックブログの新着記事',
    description: '企業のテックブログに直近1週間で公開された記事を、日付ごとにまとめています。',
    type: 'website',
    locale: 'ja_JP',
    url: `${SITE_URL}/tech-blogs`,
  },
};

const dateFormat = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'UTC',
  month: 'numeric',
  day: 'numeric',
  weekday: 'short',
});

export default async function TechBlogsPage() {
  const articles = await getTechBlogArticles();
  const now = new Date().getTime();
  const groups = groupRecentArticles(articles, now);

  return (
    <div className="bg-cream text-ink">
      <div className="mx-auto max-w-6xl px-4 py-8 md:py-14">
        <SectionHeading as="h1" variant="frame" center={false}>
          企業テックブログの新着
        </SectionHeading>
        <p className="mt-4 text-sm leading-7 text-ink-muted">
          直近1週間に公開された記事です。記事を押すと、各社のブログが新しいタブで開きます。記事の情報は
          <a
            href="https://yamadashy.github.io/tech-blog-rss-feed/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-brand-blue underline"
          >
            企業テックブログRSS
          </a>
          から取得しています。
        </p>

        {groups.length === 0 && (
          <p className="mt-10 text-sm">
            {articles.length === 0
              ? '記事を取得できませんでした。時間をおいてから、もう一度開いてください。'
              : '直近1週間に公開された記事はありません。'}
          </p>
        )}

        {groups.map(({ date, articles: items }) => (
          <section key={date} className="mt-10">
            <h2 className="mb-5 border-b border-ink/20 pb-2 text-lg font-bold">
              <time dateTime={date}>{dateFormat.format(new Date(date))}</time>
            </h2>
            <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-4">
              {items.map((article) => (
                <TechBlogCard key={article.url} article={article} now={now} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
