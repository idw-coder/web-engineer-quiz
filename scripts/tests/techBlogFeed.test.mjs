import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatElapsed,
  findOgImage,
  parseTechBlogFeed,
  pickLatestPerBlog,
} from '../../src/lib/techBlogFeed.ts';

const item = ({
  title = '記事',
  link = 'https://example.com/a',
  date = 'Wed, 30 Dec 2026 08:49:10 GMT',
  extra = '',
} = {}) =>
  `<item><title><![CDATA[${title}]]></title><link>${link}</link><pubDate>${date}</pubDate>${extra}</item>`;
const feed = (...items) =>
  `<rss><channel><title>配信元</title>${items.join('')}</channel></rss>`;

test('記事の項目を読み、文字参照を戻す', () => {
  const [article] = parseTechBlogFeed(
    feed(
      item({
        title: 'A & B',
        link: 'https://example.com/a?x=1&amp;y=2',
        extra:
          '<enclosure length="0" url="https://example.com/i.png?a=1&amp;b=2"/>',
      }),
    ),
    'ブログ',
  );
  assert.deepEqual(article, {
    title: 'A & B',
    url: 'https://example.com/a?x=1&y=2',
    blogTitle: 'ブログ',
    imageUrl: 'https://example.com/i.png?a=1&b=2',
    publishedAt: '2026-12-30T08:49:10.000Z',
  });
});

test('CDATAの中のタグを要素として扱わない', () => {
  const articles = parseTechBlogFeed(feed(item({ title: '</item><item> & <link>の使い方' })), 'ブログ');
  assert.equal(articles.length, 1);
  assert.equal(articles[0].title, '</item><item> & <link>の使い方');
});

test('https以外のリンクと、日時が読めない記事を除く', () => {
  assert.deepEqual(
    parseTechBlogFeed(
      feed(
        item({ link: 'javascript:alert(1)' }),
        item({ link: 'http://example.com/' }),
        item({ date: 'unknown' }),
      ),
      'ブログ',
    ),
    [],
  );
});

test('経過時間を分・時間・日で表す', () => {
  const now = Date.parse('2026-12-30T10:00:00Z');
  assert.equal(formatElapsed('2026-12-30T09:59:30Z', now), 'たった今');
  assert.equal(formatElapsed('2026-12-30T09:21:00Z', now), '39分前');
  assert.equal(formatElapsed('2026-12-30T07:00:00Z', now), '3時間前');
  assert.equal(formatElapsed('2026-12-28T09:00:00Z', now), '2日前');
});

test('同じURLの記事は1件にし、新しい順に並べる', () => {
  const articles = parseTechBlogFeed(
    feed(
      item({ title: '古い', date: 'Mon, 28 Dec 2026 00:00:00 GMT' }),
      item({ title: '重複', date: 'Mon, 28 Dec 2026 00:00:00 GMT' }),
      item({ title: '新しい', link: 'https://example.com/b' }),
    ),
    'ブログ',
  );
  assert.deepEqual(
    articles.map((a) => a.title),
    ['新しい', '古い'],
  );
});

test('画像がない、または画像がhttpの記事は、画像なしで残す', () => {
  const articles = parseTechBlogFeed(
    feed(
      item(),
      item({
        link: 'https://example.com/b',
        extra: '<enclosure url="http://example.com/i.png"/>',
      }),
    ),
    'ブログ',
  );
  assert.deepEqual(
    articles.map((a) => a.imageUrl),
    [null, null],
  );
});

test('og:image を属性の順番に関係なく読み、https以外は使わない', () => {
  const page = 'https://example.com/entry/1';
  assert.equal(
    findOgImage('<meta property="og:image" content="https://cdn.example.net/i.png?a=1&amp;b=2"/>', page),
    'https://cdn.example.net/i.png?a=1&b=2',
  );
  assert.equal(
    findOgImage("<meta content='/i.png' property='og:image'>", page),
    'https://example.com/i.png',
  );
  assert.equal(findOgImage('<meta property="og:image" content="http://example.com/i.png">', page), null);
  assert.equal(findOgImage('<meta property="og:image:width" content="1200">', page), null);
});

test('トップ用には各ブログの最新1件だけを、新しい順に選ぶ', () => {
  const blog = (title, ...dates) => ({
    title,
    articles: dates.map((publishedAt) => ({ title: `${title} ${publishedAt}`, publishedAt })),
  });
  const picked = pickLatestPerBlog(
    [blog('A', '2026-12-01'), blog('B', '2026-12-30', '2026-12-29'), blog('C'), blog('D', '2026-12-25')],
    2,
  );
  assert.deepEqual(
    picked.map((a) => a.title),
    ['B 2026-12-30', 'D 2026-12-25'],
  );
});
