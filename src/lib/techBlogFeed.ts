export interface TechBlogArticle {
  title: string;
  url: string;
  blogTitle: string;
  imageUrl: string | null;
  /** ISO 8601（UTC） */
  publishedAt: string;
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

function toUrl(value: string, protocols: string[]) {
  try {
    const url = new URL(value);
    return protocols.includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** RSS 2.0 を読み、新しい順に並べる。タイトル・URL・日時のどれかが欠けた記事は除く。 */
export function parseTechBlogFeed(rawXml: string): TechBlogArticle[] {
  const xml = escapeCdata(rawXml);
  const channelTitle = readText(xml.split(/<item[\s>]/, 1)[0], 'title');
  const articles = new Map<string, TechBlogArticle>();

  for (const [, item] of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/g)) {
    // originalTitle と blogTitle は、集約RSSが独自に付けている要素
    const title = readText(item, 'originalTitle') || readText(item, 'title');
    const url = toUrl(readText(item, 'link'), ['https:', 'http:']);
    const published = new Date(readText(item, 'pubDate'));
    if (!title || !url || Number.isNaN(published.getTime())) continue;
    // 同じ記事が別のブログ名で重複して届くことがあるため、先に出たほうを残す
    if (articles.has(url)) continue;

    const image = /<enclosure\s[^>]*?\burl="([^"]*)"/.exec(item);
    articles.set(url, {
      title,
      url,
      // Zennのブログ名は「〇〇のフィード」「〇〇さんのフィード」の形で届く
      blogTitle: readText(item, 'blogTitle').replace(/(?:さん)?のフィード$/, '') || channelTitle,
      imageUrl: image ? toUrl(decodeEntities(image[1]), ['https:']) : null,
      publishedAt: published.toISOString(),
    });
  }

  return [...articles.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

const TOKYO_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function toTokyoDate(time: number) {
  return new Date(time + TOKYO_OFFSET_MS).toISOString().slice(0, 10);
}

/** 今日を含む直近7日分を、日本時間の日付ごとにまとめる。未来の日時の記事は除く。 */
export function groupRecentArticles(articles: TechBlogArticle[], now: number) {
  const oldest = toTokyoDate(now - 6 * DAY_MS);
  const groups = new Map<string, TechBlogArticle[]>();

  for (const article of articles) {
    const time = Date.parse(article.publishedAt);
    const date = toTokyoDate(time);
    if (time > now || date < oldest) continue;
    const group = groups.get(date);
    if (group) group.push(article);
    else groups.set(date, [article]);
  }

  return [...groups].map(([date, items]) => ({ date, articles: items }));
}

export function formatElapsed(publishedAt: string, now: number) {
  const minutes = Math.floor((now - Date.parse(publishedAt)) / 60_000);
  if (minutes < 1) return 'たった今';
  if (minutes < 60) return `${minutes}分前`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}時間前`;
  return `${Math.floor(minutes / (24 * 60))}日前`;
}
