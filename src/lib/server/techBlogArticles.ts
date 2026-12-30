import { parseTechBlogFeed, type TechBlogArticle } from '@/lib/techBlogFeed';

const FEED_URL = 'https://yamadashy.github.io/tech-blog-rss-feed/feeds/rss.xml';
const REFRESH_INTERVAL_MS = 60 * 60 * 1000;
const RETRY_INTERVAL_MS = 5 * 60 * 1000;

interface TechBlogStore {
  articles: TechBlogArticle[];
  nextFetchAt: number;
  pending: Promise<void> | null;
}

// ページごとにモジュールが複製されても同じ記事を使えるよう、globalThis に置く。
const globalForTechBlog = globalThis as typeof globalThis & { techBlogStore?: TechBlogStore };
const store = (globalForTechBlog.techBlogStore ??= {
  articles: [],
  nextFetchAt: 0,
  pending: null,
});

async function refresh() {
  try {
    const response = await fetch(FEED_URL, {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`RSS responded with ${response.status}`);

    const articles = parseTechBlogFeed(await response.text());
    if (articles.length === 0) throw new Error('RSS contained no readable articles');
    store.articles = articles;
    store.nextFetchAt = Date.now() + REFRESH_INTERVAL_MS;
  } catch (error) {
    // 前回取得した記事があれば、それを出し続ける
    console.error('[tech-blogs] Failed to fetch the RSS feed.', error);
    store.nextFetchAt = Date.now() + RETRY_INTERVAL_MS;
  } finally {
    store.pending = null;
  }
}

/** 手元の記事をすぐ返し、古ければ裏で更新する。サーバーの起動直後は空配列になる。 */
export function getCachedTechBlogArticles(): TechBlogArticle[] {
  if (Date.now() >= store.nextFetchAt) store.pending ??= refresh();
  return store.articles;
}

/** 手元に記事がなければ、取得が終わるまで待つ。取得できなければ空配列を返す。 */
export async function getTechBlogArticles(): Promise<TechBlogArticle[]> {
  const articles = getCachedTechBlogArticles();
  if (articles.length > 0 || !store.pending) return articles;
  await store.pending;
  return store.articles;
}
