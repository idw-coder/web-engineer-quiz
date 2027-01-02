import { SectionHeading } from '@/components/SectionHeading';
import { TechBlogCard } from '@/components/TechBlogCard';
import { getTechBlogs } from '@/lib/server/techBlogArticles';
import { SITE_URL } from '@/lib/site';
import type { Metadata } from 'next';

// ビルド時の取得結果や「39分前」の表示がHTMLに固定されないよう、アクセスごとに描画する。
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '企業テックブログの新着記事',
  description: '企業のテックブログに公開された新しい記事を、ブログごとにまとめています。',
  alternates: { canonical: '/tech-blogs' },
  openGraph: {
    title: '企業テックブログの新着記事',
    description: '企業のテックブログに公開された新しい記事を、ブログごとにまとめています。',
    type: 'website',
    locale: 'ja_JP',
    url: `${SITE_URL}/tech-blogs`,
  },
};

export default async function TechBlogsPage() {
  const blogs = await getTechBlogs();
  const now = new Date().getTime();

  return (
    <div className="bg-cream text-ink">
      <div className="mx-auto max-w-6xl px-4 py-8 md:py-14">
        <SectionHeading as="h1" variant="frame" center={false}>
          企業テックブログの新着
        </SectionHeading>
        <p className="mt-4 text-sm leading-7 text-ink-muted">
          記事を押すと、各社のブログが新しいタブで開きます。
        </p>

        {blogs.length === 0 && (
          <p className="mt-10 text-sm">
            記事を取得できませんでした。時間をおいてから、もう一度開いてください。
          </p>
        )}

        {blogs.map((blog) => (
          <section key={blog.title} className="mt-10">
            <h2 className="mb-5 border-b border-ink/20 pb-2 text-lg font-bold">{blog.title}</h2>
            <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-4">
              {blog.articles.map((article) => (
                <TechBlogCard key={article.url} article={article} now={now} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
