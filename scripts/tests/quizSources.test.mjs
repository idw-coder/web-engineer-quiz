// 実行: pnpm test（node --test scripts/tests/*.test.mjs）
// 出典のページは取得しない。fetch は差し替える
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SOURCE_USER_AGENT,
  checkQuizSources,
  decodeHtmlEntities,
  fetchSourcePage,
  formatSourceCheck,
  htmlToText,
  quoteMatches,
} from '../lib/quiz-sources.mjs';

test('本文テキスト: script・style・noscript とコメントを除く', () => {
  const html = `<!DOCTYPE html><html><head><title>T</title>
    <style>.a { color: red }</style>
    <script type="text/javascript">var x = "</p>";</script>
    <SCRIPT>alert(1)</SCRIPT>
  </head><body><!-- comment --><noscript>Enable JS</noscript><p>Body text.</p></body></html>`;
  assert.equal(htmlToText(html), 'T Body text.');
});

test('本文テキスト: ブロックの境目は空白にし、文中の要素は空白を入れずにつなぐ', () => {
  assert.equal(htmlToText('<p>First.</p><p>Second.</p>'), 'First. Second.');
  assert.equal(htmlToText('<li>a</li><li>b</li><br>c'), 'a b c');
  assert.equal(htmlToText('Use <code>aws s3 ls</code>, then <a href="/x">see <b>this</b></a>.'), 'Use aws s3 ls, then see this.');
  assert.equal(htmlToText('<div data-x="a>b" title=\'c>d\'>text</div>'), 'text');
  assert.equal(htmlToText('1 < 2 and 3 > 2'), '1 < 2 and 3 > 2');
});

test('本文テキスト: HTMLエンティティを戻す', () => {
  assert.equal(decodeHtmlEntities('&lt;p&gt; &amp; &quot;x&quot; &#39;y&#x27; &#x1F600; &mdash;'), `<p> & "x" 'y' 😀 —`);
  assert.equal(decodeHtmlEntities('&unknownentity; &amp'), '&unknownentity; &amp');
  assert.equal(decodeHtmlEntities('&#0; &#xD800;'), '\uFFFD \uFFFD');
  assert.equal(htmlToText('<p>&lt;script&gt; is text</p>'), '<script> is text');
  assert.equal(htmlToText('&amp;lt;'), '&lt;');
});

test('本文テキスト: 空白（改行・タブ・&nbsp;）を半角スペース1つにまとめ、全角スペースは残す', () => {
  assert.equal(htmlToText('  a\n\n\tb&nbsp;&nbsp;c\r\n  '), 'a b c');
  assert.equal(htmlToText('<p>\n  Amazon\n  S3\n</p>'), 'Amazon S3');
  assert.equal(htmlToText('全角\u3000スペース'), '全角\u3000スペース');
});

test('quote の一致: 空白をまとめて比べ、大文字小文字・全角半角は区別する', () => {
  const page = htmlToText('<p>Amazon S3 is an object storage service.</p><p>次の文。</p>');
  assert.equal(quoteMatches(page, 'Amazon S3 is an object storage service.'), true);
  assert.equal(quoteMatches(page, '  Amazon\n S3   is an object\tstorage service. '), true);
  assert.equal(quoteMatches(page, 'service. 次の文。'), true);
  assert.equal(quoteMatches(page, 'amazon s3 is an object storage service.'), false);
  assert.equal(quoteMatches(page, 'Amazon Ｓ3 is an object storage service.'), false);
  assert.equal(quoteMatches(page, 'Amazon S3 is a object storage service.'), false);
  assert.equal(quoteMatches(page, '   '), false);
});

test('取得: GET でリダイレクトを追い、User-Agent とタイムアウトを付ける', async () => {
  let call;
  const page = await fetchSourcePage('https://docs.example.com/a', {
    fetchImpl: async (u, init) => {
      call = { u, init };
      return new Response('<p>Hello &amp; world</p>', { status: 200 });
    },
  });
  assert.equal(call.u, 'https://docs.example.com/a');
  assert.equal(call.init.method, 'GET');
  assert.equal(call.init.redirect, 'follow');
  assert.equal(call.init.headers['User-Agent'], SOURCE_USER_AGENT);
  assert.ok(call.init.signal instanceof AbortSignal);
  assert.deepEqual(page, { ok: true, status: 200, text: 'Hello & world', message: 'HTTP 200' });
});

test('取得: 200以外・通信エラー・タイムアウトはエラー', async () => {
  for (const status of [404, 403, 500, 204]) {
    const page = await fetchSourcePage('https://x.example/', {
      fetchImpl: async () => new Response(status === 204 ? null : 'x', { status }),
    });
    assert.deepEqual(page, { ok: false, status, text: null, message: `HTTP ${status}（200以外）` });
  }

  const network = await fetchSourcePage('https://x.example/', {
    fetchImpl: async () => {
      throw new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code: 'ECONNREFUSED' }) });
    },
  });
  assert.deepEqual(network, { ok: false, status: null, text: null, message: '通信エラー（ECONNREFUSED）' });

  const hang = (_u, init) =>
    new Promise((_, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason));
    });
  const timeout = await fetchSourcePage('https://x.example/', { fetchImpl: hang, timeoutMs: 10 });
  assert.equal(timeout.ok, false);
  assert.match(timeout.message, /タイムアウト/);
});

test('取得: Content-Type の charset で本文を読む', async () => {
  const bytes = new TextEncoder().encode('<p>caf\u00e9</p>');
  const latin1 = Buffer.from('<p>caf\u00e9</p>', 'latin1');
  const utf8 = await fetchSourcePage('https://x.example/', {
    fetchImpl: async () => new Response(bytes, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
  });
  const iso = await fetchSourcePage('https://x.example/', {
    fetchImpl: async () => new Response(latin1, { status: 200, headers: { 'Content-Type': 'text/html; charset=ISO-8859-1' } }),
  });
  assert.equal(utf8.text, 'caf\u00e9');
  assert.equal(iso.text, 'caf\u00e9');
});

const QUOTE_A = 'Amazon S3 Standard is designed for frequently accessed data.';
const QUOTE_B = 'S3 Glacier Deep Archive is the lowest-cost storage class.';

const raw = {
  category: 'aws-basic',
  quizzes: [
    {
      slug: 'aws-a',
      sources: [
        { url: 'https://docs.example.com/s3', checked_at: '2026-12-19', quote: QUOTE_A, supports: ['choices[0]', 'explanation'] },
        { url: 'https://docs.example.com/s3', checked_at: '2026-12-19', quote: QUOTE_B, supports: ['choices[1]'] },
      ],
    },
    {
      slug: 'aws-b',
      sources: [
        { url: 'https://docs.example.com/missing', checked_at: '2026-12-19', quote: QUOTE_A, supports: ['choices[0]'] },
        { url: 'https://docs.example.com/down', checked_at: '2026-12-19', quote: QUOTE_A, supports: ['choices[1]', 'explanation'] },
      ],
    },
  ],
};

function fakeFetch(calls) {
  return async (url) => {
    calls.push(url);
    if (url === 'https://docs.example.com/s3') {
      return new Response(`<html><body><h1>S3</h1><p>${QUOTE_A}</p><p>Other text.</p></body></html>`, { status: 200 });
    }
    if (url === 'https://docs.example.com/missing') return new Response('Not Found', { status: 404 });
    throw new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code: 'ECONNRESET' }) });
  };
}

test('出典の確認: 200で一致・200で不一致・404・通信エラーを判定し、同じURLは1回だけ取得する', async () => {
  const calls = [];
  const result = await checkQuizSources(raw, { fetchImpl: fakeFetch(calls) });

  assert.deepEqual(calls.toSorted(), [
    'https://docs.example.com/down',
    'https://docs.example.com/missing',
    'https://docs.example.com/s3',
  ]);
  assert.equal(result.fetchedCount, 3);
  assert.equal(result.errorCount, 3);
  assert.deepEqual(
    result.quizzes.map((quiz) => [quiz.slug, quiz.sources.map((s) => [s.index, s.ok, s.message])]),
    [
      [
        'aws-a',
        [
          [0, true, 'HTTP 200'],
          [1, false, 'quote がページ本文に見つかりません'],
        ],
      ],
      [
        'aws-b',
        [
          [0, false, 'HTTP 404（200以外）'],
          [1, false, '通信エラー（ECONNRESET）'],
        ],
      ],
    ],
  );
});

test('出典の確認: すべて一致すればエラー0件', async () => {
  const onlyA = {
    ...raw,
    quizzes: [{ ...raw.quizzes[0], sources: [raw.quizzes[0].sources[0]] }],
  };
  const result = await checkQuizSources(onlyA, { fetchImpl: fakeFetch([]) });
  assert.equal(result.errorCount, 0);
  assert.match(formatSourceCheck(result).join('\n'), /エラーはありません/);
});

test('出典の確認: リダイレクト先が自サイトならエラー', async () => {
  const redirected = new Response(`<p>${QUOTE_A}</p>`, { status: 200 });
  Object.defineProperty(redirected, 'url', { value: 'https://study.ntorelabo.com/books/aws' });
  const page = await fetchSourcePage('https://short.example/x', { fetchImpl: async () => redirected });
  assert.equal(page.ok, false);
  assert.match(page.message, /リダイレクト先が出典にできないURL/);
});

test('出典の確認: 表示は問題ごとにまとめ、URL・判定・supports・quote を出す', async () => {
  const result = await checkQuizSources(raw, { fetchImpl: fakeFetch([]) });
  const text = formatSourceCheck(result).join('\n');
  assert.match(text, /^出典を確かめました: 2問、出典 4 件（取得したURL 3 件）/);
  assert.match(
    text,
    /quizzes\[0\] \(aws-a\):\n {2}OK {2}sources\[0\] https:\/\/docs\.example\.com\/s3\n {6}quote を確認（HTTP 200）\n {6}supports: choices\[0\], explanation\n {6}quote: Amazon S3 Standard/,
  );
  assert.match(text, /NG {2}sources\[1\] https:\/\/docs\.example\.com\/s3\n {6}quote がページ本文に見つかりません/);
  assert.match(text, /エラーが 3 件あります。$/);
});
