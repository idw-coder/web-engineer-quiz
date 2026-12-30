import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatElapsed,
  groupRecentArticles,
  parseTechBlogFeed,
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
        link: 'https://example.com/a?x=1&amp;y=2',
        extra:
          '<enclosure length="0" url="https://example.com/i.png?a=1&amp;b=2"/><_custom><originalTitle>A &amp; B</originalTitle><blogTitle>ブログ</blogTitle></_custom>',
      }),
    ),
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
  const articles = parseTechBlogFeed(feed(item({ title: '</item><item> & <link>の使い方' })));
  assert.equal(articles.length, 1);
  assert.equal(articles[0].title, '</item><item> & <link>の使い方');
  assert.equal(articles[0].blogTitle, '配信元');
});

test('http・https以外のリンクと、日時が読めない記事を除く', () => {
  assert.deepEqual(
    parseTechBlogFeed(feed(item({ link: 'javascript:alert(1)' }), item({ date: 'unknown' }))),
    [],
  );
});

test('日本時間の日付で直近7日分をまとめ、未来の記事を除く', () => {
  const now = Date.parse('2026-12-30T10:00:00Z');
  const dates = [
    'Wed, 30 Dec 2026 11:00:00 GMT',
    'Tue, 29 Dec 2026 15:00:00 GMT',
    'Tue, 29 Dec 2026 14:59:59 GMT',
    'Wed, 23 Dec 2026 15:00:00 GMT',
    'Wed, 23 Dec 2026 14:59:59 GMT',
  ];
  const articles = parseTechBlogFeed(
    feed(...dates.map((date, i) => item({ date, link: `https://example.com/${i}` }))),
  );
  assert.deepEqual(
    groupRecentArticles(articles, now).map((g) => [g.date, g.articles.length]),
    [
      ['2026-12-30', 1],
      ['2026-12-29', 1],
      ['2026-12-24', 1],
    ],
  );
});

test('経過時間を分・時間・日で表す', () => {
  const now = Date.parse('2026-12-30T10:00:00Z');
  assert.equal(formatElapsed('2026-12-30T09:59:30Z', now), 'たった今');
  assert.equal(formatElapsed('2026-12-30T09:21:00Z', now), '39分前');
  assert.equal(formatElapsed('2026-12-30T07:00:00Z', now), '3時間前');
  assert.equal(formatElapsed('2026-12-28T09:00:00Z', now), '2日前');
});

test('同じURLの記事は先に出たほうを残し、ブログ名の「のフィード」を外す', () => {
  const blog = (name) => `<_custom><blogTitle>${name}</blogTitle></_custom>`;
  const articles = parseTechBlogFeed(
    feed(
      item({ extra: blog('A社さんのフィード') }),
      item({ extra: blog('A社 Blogのフィード') }),
      item({ link: 'https://example.com/b', extra: blog('B社 Blogのフィード') }),
    ),
  );
  assert.deepEqual(
    articles.map((a) => a.blogTitle),
    ['A社', 'B社 Blog'],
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
  );
  assert.deepEqual(
    articles.map((a) => a.imageUrl),
    [null, null],
  );
});
