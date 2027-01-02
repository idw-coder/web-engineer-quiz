export interface TechBlogArticle {
  title: string;
  url: string;
  blogTitle: string;
  imageUrl: string | null;
  /** ISO 8601（UTC） */
  publishedAt: string;
}

export interface TechBlog {
  title: string;
  /** 新しい順 */
  articles: TechBlogArticle[];
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function decodeEntities(value: string) {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, body: string) => {
    if (!body.startsWith('#')) return NAMED_ENTITIES[body.toLowerCase()] ?? entity;
    const code = /^#x/i.test(body) ? parseInt(body.slice(2), 16) : Number(body.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

// 本文に書かれた <item> などを要素と取り違えないよう、先にCDATAを文字参照へ直す。
function escapeCdata(xml: string) {
  return xml.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, text: string) =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
  );
}

function readText(xml: string, tag: string) {
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`).exec(xml);
  return match ? decodeEntities(match[1]).trim() : '';
}

function toHttpsUrl(value: string, base?: string) {
  try {
    const url = new URL(value, base);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/** RSS 2.0 を読み、新しい順に並べる。タイトル・URL・日時のどれかが欠けた記事は除く。 */
export function parseTechBlogFeed(rawXml: string, blogTitle: string): TechBlogArticle[] {
  const xml = escapeCdata(rawXml);
  const articles = new Map<string, TechBlogArticle>();

  for (const [, item] of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/g)) {
    const title = readText(item, 'title');
    const url = toHttpsUrl(readText(item, 'link'));
    const published = new Date(readText(item, 'pubDate'));
    if (!title || !url || Number.isNaN(published.getTime()) || articles.has(url)) continue;

    const image = /<enclosure\s[^>]*?\burl="([^"]*)"/.exec(item);
    articles.set(url, {
      title,
      url,
      blogTitle,
      imageUrl: image ? toHttpsUrl(decodeEntities(image[1])) : null,
      publishedAt: published.toISOString(),
    });
  }

  return [...articles.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

/** 記事ページのHTMLから og:image のURLを読む。 */
export function findOgImage(html: string, pageUrl: string) {
  for (const [tag] of html.matchAll(/<meta\s[^>]*>/gi)) {
    if (!/\bproperty=["']og:image["']/i.test(tag)) continue;
    const content = /\bcontent=(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const value = content?.[1] ?? content?.[2];
    if (value) return toHttpsUrl(decodeEntities(value), pageUrl);
  }
  return null;
}

/** 各ブログの最新1件を集め、新しい順に並べる。投稿の多いブログだけで埋まるのを防ぐ。 */
export function pickLatestPerBlog(blogs: TechBlog[], count: number) {
  return blogs
    .flatMap((blog) => blog.articles.slice(0, 1))
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    .slice(0, count);
}

export function formatElapsed(publishedAt: string, now: number) {
  const minutes = Math.floor((now - Date.parse(publishedAt)) / 60_000);
  if (minutes < 1) return 'たった今';
  if (minutes < 60) return `${minutes}分前`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}時間前`;
  return `${Math.floor(minutes / (24 * 60))}日前`;
}
