import {
  findOgImage,
  parseTechBlogFeed,
  type TechBlog,
  type TechBlogArticle,
} from '@/lib/techBlogFeed';

const BLOGS = [
  { title: 'DMM Developers Blog', feedUrl: 'https://developersblog.dmm.com/rss' },
  { title: 'Sansan Tech Blog', feedUrl: 'https://buildersbox.corp-sansan.com/rss' },
  { title: 'PLAY DEVELOPERS BLOG', feedUrl: 'https://developers.play.jp/rss' },
  { title: 'DevelopersIO', feedUrl: 'https://dev.classmethod.jp/feed/' },
  { title: 'さくらのナレッジ', feedUrl: 'https://knowledge.sakura.ad.jp/feed/' },
];
const ARTICLES_PER_BLOG = 8;
const REFRESH_INTERVAL_MS = 60 * 60 * 1000;
const RETRY_INTERVAL_MS = 5 * 60 * 1000;
const ARTICLE_HTML_LIMIT = 64 * 1024;

interface BlogState {
  articles: TechBlogArticle[];
  nextFetchAt: number;
}

interface TechBlogStore {
  blogs: Map<string, BlogState>;
  pending: Promise<void> | null;
}

// ページごとにモジュールが複製されても同じ記事を使えるよう、globalThis に置く。
const globalForTechBlog = globalThis as typeof globalThis & { techBlogFeedStore?: TechBlogStore };
const store: TechBlogStore = (globalForTechBlog.techBlogFeedStore ??= {
  blogs: new Map<string, BlogState>(),
  pending: null,
});

/** 記事ページの先頭だけを読み、og:image を探す。 */
async function fetchOgImage(articleUrl: string) {
  const response = await fetch(articleUrl, {
    cache: 'no-store',
    // 記事のURLはRSSから届く値なので、ほかのホストへ転送されないようにする
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('html')) {
    await response.body?.cancel();
    return null;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let html = '';
  let size = 0;
  while (size < ARTICLE_HTML_LIMIT && !html.includes('</head>')) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    html += decoder.decode(value, { stream: true });
  }
  // 残りは受信せずに接続を閉じる
  await reader.cancel();
  return findOgImage(html, articleUrl);
}

/** RSSに画像がない記事の画像を補う。相手のサイトに負荷をかけないよう1件ずつ読む。 */
async function fillImages(state: BlogState, host: string) {
  for (const article of state.articles) {
    if (article.imageUrl || new URL(article.url).host !== host) continue;
    try {
      article.imageUrl = await fetchOgImage(article.url);
    } catch (error) {
      // 次のRSS更新のときに、もう一度試す
      console.error(`[tech-blogs] Failed to read og:image of ${article.url}`, error);
    }
  }
}

async function refreshBlog({ title, feedUrl }: (typeof BLOGS)[number]) {
  const previous = store.blogs.get(title)?.articles ?? [];
  try {
    const response = await fetch(feedUrl, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`RSS responded with ${response.status}`);

    const now = Date.now();
    const articles = parseTechBlogFeed(await response.text(), title)
      .filter((article) => Date.parse(article.publishedAt) <= now)
      .slice(0, ARTICLES_PER_BLOG);
    if (articles.length === 0) throw new Error('RSS contained no readable articles');

    const knownImages = new Map(previous.map((article) => [article.url, article.imageUrl]));
    for (const article of articles) article.imageUrl ??= knownImages.get(article.url) ?? null;

    const state = { articles, nextFetchAt: now + REFRESH_INTERVAL_MS };
    store.blogs.set(title, state);
    // 記事は先に表示できるようにし、画像の取得は待たない
    void fillImages(state, new URL(feedUrl).host);
  } catch (error) {
    // 前回取得した記事があれば、それを出し続ける
    console.error(`[tech-blogs] Failed to fetch the RSS feed of ${title}.`, error);
    store.blogs.set(title, { articles: previous, nextFetchAt: Date.now() + RETRY_INTERVAL_MS });
  }
}

function startRefreshIfDue() {
  if (store.pending) return;
  const now = Date.now();
  const due = BLOGS.filter(({ title }) => now >= (store.blogs.get(title)?.nextFetchAt ?? 0));
  if (due.length === 0) return;
  store.pending = Promise.all(due.map(refreshBlog)).then(() => {
    store.pending = null;
  });
}

function readBlogs(): TechBlog[] {
  return BLOGS.map(({ title }) => ({ title, articles: store.blogs.get(title)?.articles ?? [] }))
    .filter((blog) => blog.articles.length > 0)
    .sort((a, b) => b.articles[0].publishedAt.localeCompare(a.articles[0].publishedAt));
}

/** 手元の記事をすぐ返し、古ければ裏で更新する。サーバーの起動直後は空配列になる。 */
export function getCachedTechBlogs(): TechBlog[] {
  startRefreshIfDue();
  return readBlogs();
}

/** 手元に記事がなければ、取得が終わるまで待つ。どのブログも取得できなければ空配列を返す。 */
export async function getTechBlogs(): Promise<TechBlog[]> {
  const blogs = getCachedTechBlogs();
  if (blogs.length > 0 || !store.pending) return blogs;
  await store.pending;
  return readBlogs();
}
