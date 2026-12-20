// 出典（sources）のページを取得し、quote がページ本文にあるかを確かめる。
// quiz:check-sources と quiz:add（送信の前）から使う。
//
// - 同じURLは1回だけ取得する。リダイレクトは追い、最終的なステータスが200でなければエラー
// - 本文テキストは、script・style・noscript とタグを除き、HTMLエンティティを戻し、空白をまとめて作る
// - quote も空白をまとめ、本文テキストに含まれるかを大文字小文字を区別して確かめる。全角・半角の違いなどは吸収しない
// 取得する関数は引数で受け取り、テストでは差し替える（実際のネットワークには出ない）。
import { collapseWhitespace, isForbiddenSourceUrl, loadAndValidateQuizFile } from './quiz-file.mjs';

export const SOURCE_FETCH_TIMEOUT_MS = 30_000;
export const SOURCE_FETCH_CONCURRENCY = 4;
export const SOURCE_USER_AGENT = 'web-engineer-quiz-source-check';

/** 文の途中に置かれる要素。タグを除くときに空白を入れない（`<code>S3</code>.` を `S3.` にする） */
const INLINE_TAGS = new Set([
  'a', 'abbr', 'b', 'bdi', 'bdo', 'cite', 'code', 'data', 'del', 'dfn', 'em', 'font', 'i', 'img', 'ins', 'kbd',
  'mark', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'tt', 'u', 'var', 'wbr',
]);

/** よく使われる名前付き文字参照。ここにないものは戻さずにそのまま残す */
const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  nbsp: '\u00a0', ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009', zwnj: '\u200c', zwj: '\u200d', shy: '\u00ad',
  Tab: '\t', NewLine: '\n',
  ndash: '–', mdash: '—', hyphen: '‐', minus: '−',
  lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„',
  laquo: '«', raquo: '»', lsaquo: '‹', rsaquo: '›',
  hellip: '…', middot: '·', bull: '•', prime: '′', Prime: '″', dagger: '†', Dagger: '‡', permil: '‰',
  copy: '©', reg: '®', trade: '™', deg: '°', sect: '§', para: '¶', micro: 'µ',
  plusmn: '±', times: '×', divide: '÷', le: '≤', ge: '≥', ne: '≠', asymp: '≈', infin: '∞',
  frac12: '½', frac14: '¼', frac34: '¾', sup1: '¹', sup2: '²', sup3: '³',
  larr: '←', rarr: '→', uarr: '↑', darr: '↓', harr: '↔', lArr: '⇐', rArr: '⇒', hArr: '⇔',
  cent: '¢', pound: '£', yen: '¥', euro: '€', iexcl: '¡', iquest: '¿', check: '✓', cross: '✗',
};

/** 数値文字参照と、NAMED_ENTITIES にある名前付き文字参照を文字に戻す */
export function decodeHtmlEntities(text) {
  return text.replace(/&(#[xX][0-9a-fA-F]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*);/g, (match, name) => {
    if (name[0] !== '#') return Object.hasOwn(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : match;
    const hex = name[1] === 'x' || name[1] === 'X';
    const code = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
    if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '\uFFFD';
    return String.fromCodePoint(code);
  });
}

const ATTRIBUTES = `(?:[^>"']|"[^"]*"|'[^']*')*`;
const COMMENT_PATTERN = /<!--[\s\S]*?(?:-->|$)/g;
const RAW_TEXT_PATTERN = new RegExp(`<(script|style|noscript)\\b${ATTRIBUTES}>[\\s\\S]*?(?:</\\1\\s*>|$)`, 'gi');
const TAG_PATTERN = new RegExp(`</?([A-Za-z][A-Za-z0-9-]*)${ATTRIBUTES}>`, 'g');
const DECLARATION_PATTERN = /<[!?][^>]*>/g;

/** HTMLから本文テキストを作る。quote と比べるので、quote と同じく空白をまとめる */
export function htmlToText(html) {
  const withoutTags = html
    .replace(COMMENT_PATTERN, ' ')
    .replace(RAW_TEXT_PATTERN, ' ')
    .replace(DECLARATION_PATTERN, ' ')
    .replace(TAG_PATTERN, (_, name) => (INLINE_TAGS.has(name.toLowerCase()) ? '' : ' '));
  return collapseWhitespace(decodeHtmlEntities(withoutTags));
}

/** quote（空白をまとめたもの）が本文テキストに含まれていれば true。大文字小文字を区別する */
export function quoteMatches(pageText, quote) {
  const normalized = collapseWhitespace(quote);
  return normalized !== '' && pageText.includes(normalized);
}

function charsetOf(contentType, bytes) {
  const header = /charset\s*=\s*["']?([^;"'\s]+)/i.exec(contentType ?? '');
  if (header) return header[1];
  const head = Buffer.from(bytes.subarray(0, 4096)).toString('latin1');
  const meta = /<meta[^>]+charset\s*=\s*["']?([^"'\s/>;]+)/i.exec(head);
  return meta ? meta[1] : 'utf-8';
}

function decodeBody(bytes, contentType) {
  try {
    return new TextDecoder(charsetOf(contentType, bytes)).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

function describeFetchError(error, timeoutMs) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return `タイムアウト（${timeoutMs / 1000}秒）`;
  const code = error?.cause?.code ?? error?.code;
  return typeof code === 'string' ? `通信エラー（${code}）` : '通信エラー';
}

/**
 * 1つのURLを取得し、本文テキストを作る。例外は投げず、{ ok, status, text, message } を返す。
 * ok はステータス200で本文を読めたとき true。text は ok のときだけ入る
 */
export async function fetchSourcePage(url, { fetchImpl = fetch, timeoutMs = SOURCE_FETCH_TIMEOUT_MS } = {}) {
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: { 'User-Agent': SOURCE_USER_AGENT, Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8' },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    return { ok: false, status: null, text: null, message: describeFetchError(error, timeoutMs) };
  }

  if (response.status !== 200) {
    await response.body?.cancel().catch(() => {});
    return { ok: false, status: response.status, text: null, message: `HTTP ${response.status}（200以外）` };
  }

  let finalUrl = null;
  try {
    finalUrl = response.url ? new URL(response.url) : null;
  } catch {
    finalUrl = null;
  }
  if (finalUrl && isForbiddenSourceUrl(finalUrl)) {
    await response.body?.cancel().catch(() => {});
    return { ok: false, status: 200, text: null, message: `リダイレクト先が出典にできないURLです: ${finalUrl.href}` };
  }

  let bytes;
  try {
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    return { ok: false, status: 200, text: null, message: `本文の受信中に${describeFetchError(error, timeoutMs)}` };
  }
  return { ok: true, status: 200, text: htmlToText(decodeBody(bytes, response.headers.get('content-type'))), message: 'HTTP 200' };
}

async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * 検証済みのファイルの内容（raw）について、すべての出典を確かめる。
 * 返り値の quizzes は問題ごとの結果、errorCount はエラーになった出典の数、fetchedCount は取得したURLの数
 */
export async function checkQuizSources(
  raw,
  { fetchImpl = fetch, timeoutMs = SOURCE_FETCH_TIMEOUT_MS, concurrency = SOURCE_FETCH_CONCURRENCY } = {},
) {
  const quizzes = raw.quizzes.map((quiz, quizIndex) => ({
    quiz_index: quizIndex,
    slug: quiz.slug,
    sources: quiz.sources.map((source, index) => ({ index, ...source })),
  }));

  const urls = [...new Set(quizzes.flatMap((quiz) => quiz.sources.map((source) => source.url)))];
  const pages = new Map();
  await mapWithConcurrency(urls, concurrency, async (url) => {
    pages.set(url, await fetchSourcePage(url, { fetchImpl, timeoutMs }));
  });

  let errorCount = 0;
  for (const quiz of quizzes) {
    quiz.sources = quiz.sources.map((source) => {
      const page = pages.get(source.url);
      let ok = page.ok;
      let message = page.message;
      if (page.ok && !quoteMatches(page.text, source.quote)) {
        ok = false;
        message = 'quote がページ本文に見つかりません';
      }
      if (!ok) errorCount++;
      return { ...source, ok, message };
    });
  }
  return { quizzes, errorCount, fetchedCount: urls.length };
}

function shorten(text, max = 80) {
  const chars = [...collapseWhitespace(text)];
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : chars.join('');
}

/** 確認の結果を、問題ごとにまとめた表示用の行にする */
export function formatSourceCheck({ quizzes, errorCount, fetchedCount }) {
  const sourceCount = quizzes.reduce((sum, quiz) => sum + quiz.sources.length, 0);
  const lines = [`出典を確かめました: ${quizzes.length}問、出典 ${sourceCount} 件（取得したURL ${fetchedCount} 件）`];
  for (const quiz of quizzes) {
    lines.push(`quizzes[${quiz.quiz_index}] (${quiz.slug}):`);
    for (const source of quiz.sources) {
      lines.push(`  ${source.ok ? 'OK' : 'NG'}  sources[${source.index}] ${source.url}`);
      lines.push(`      ${source.ok ? 'quote を確認（HTTP 200）' : source.message}`);
      lines.push(`      supports: ${source.supports.join(', ')}`);
      lines.push(`      quote: ${shorten(source.quote)}`);
    }
  }
  lines.push(errorCount === 0 ? 'エラーはありません。' : `エラーが ${errorCount} 件あります。`);
  return lines;
}

/**
 * ファイルを読み、quiz:validate と同じ検証をしてから、出典を確かめる。
 * 検証エラーがあれば CliError を投げる（ページは取得しない）。返り値の body は送信用の本文
 */
export async function checkSourcesOfFile(filePath, { fetchImpl, timeoutMs, concurrency, today } = {}) {
  const { raw, body } = await loadAndValidateQuizFile(filePath, today === undefined ? undefined : { today });
  const result = await checkQuizSources(raw, { fetchImpl, timeoutMs, concurrency });
  return { body, result };
}
