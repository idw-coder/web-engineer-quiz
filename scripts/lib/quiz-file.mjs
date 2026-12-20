// quiz:validate・quiz:add の入力ファイルの検証。
//
// ファイルの形は POST /api/agent/quizzes のリクエスト本文と同じで、各問題に sources（出典）を必須で足したもの。
// sources は手元の記録用で、送信時には取り除く（DBには保存しない）。
// 検証はサーバーと同じ関数（src/lib/server/agentQuizCreateRules.ts）で行い、DBを見なくてできるものはすべてここで確かめる。
// ネットワークには接続しない。出典のページを取得して quote を確かめるのは scripts/lib/quiz-sources.mjs。
import { readFile } from 'node:fs/promises';
import {
  AGENT_CREATE_ALLOWED_CATEGORIES,
  AGENT_QUIZ_CREATE_MAX_BODY_BYTES,
  isAgentCreateCategoryAllowed,
  validateAgentQuizCreateBody,
} from '../../src/lib/server/agentQuizCreateRules.ts';
import { SITE_URL } from '../../src/lib/site.ts';
import { CliError, isPlainObject } from './quiz-agent.mjs';

const SOURCE_KEYS = ['url', 'checked_at', 'quote', 'supports'];
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const SUPPORT_CHOICE_PATTERN = /^choices\[(0|[1-9]\d*)\]$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/** checked_at に使える、今日から数えた日数の上限 */
export const SOURCE_MAX_AGE_DAYS = 30;
export const QUOTE_MIN_LENGTH = 20;
export const QUOTE_MAX_LENGTH = 1000;

/** 自サイトと自リポジトリは出典にしない。ホスト名は小文字・末尾の . なしで比べる */
const FORBIDDEN_SOURCE_HOSTS = new Set(['study.ntorelabo.com', 'localhost', '127.0.0.1', '[::1]', siteHost()]);
const FORBIDDEN_GITHUB_PATH_PREFIX = '/idw-coder/web-engineer-quiz';

function siteHost() {
  try {
    return normalizeHost(new URL(SITE_URL).hostname);
  } catch {
    return 'study.ntorelabo.com';
  }
}

function normalizeHost(hostname) {
  return hostname.toLowerCase().replace(/\.$/, '');
}

/** 出典にできないURLなら true。自サイト・手元のサーバー・このリポジトリの GitHub */
export function isForbiddenSourceUrl(url) {
  const host = normalizeHost(url.hostname);
  if (FORBIDDEN_SOURCE_HOSTS.has(host)) return true;
  return (
    (host === 'github.com' || host === 'www.github.com') &&
    url.pathname.toLowerCase().startsWith(FORBIDDEN_GITHUB_PATH_PREFIX)
  );
}

function parseDate(value) {
  const match = DATE_PATTERN.exec(value);
  if (!match) return null;
  const [, year, month, day] = match.map(Number);
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return time;
}

/** 手元の時刻での今日の日付（YYYY-MM-DD） */
export function localToday(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * 空白（改行・タブ・ノーブレークスペースなど）の連続を半角スペース1つにし、前後の空白を除く。
 * 全角スペース（U+3000）は文字として残す
 */
export function collapseWhitespace(text) {
  return text.replace(/[^\S\u3000]+/g, ' ').trim();
}

/**
 * 1問分の sources を検証し、{ field, message } の配列を返す。
 * choiceCount はその問題の選択肢の数（choices が配列でなければ null）。today は YYYY-MM-DD
 */
export function validateSources(sources, { choiceCount = null, today = localToday() } = {}) {
  if (sources === undefined) {
    return [{ field: 'sources', message: 'is required (出典の url・checked_at・quote・supports)' }];
  }
  if (!Array.isArray(sources) || sources.length === 0) {
    return [{ field: 'sources', message: 'must be an array with at least one item' }];
  }

  const todayTime = parseDate(today);
  const errors = [];
  const supported = new Set();

  sources.forEach((source, index) => {
    const prefix = `sources[${index}]`;
    if (!isPlainObject(source)) {
      errors.push({ field: prefix, message: 'must be an object' });
      return;
    }

    for (const key of Object.keys(source)) {
      if (!SOURCE_KEYS.includes(key)) errors.push({ field: `${prefix}.${key}`, message: 'unknown property' });
    }

    let url = null;
    if (typeof source.url === 'string') {
      try {
        url = new URL(source.url);
      } catch {
        url = null;
      }
    }
    if (!url || url.protocol !== 'https:') {
      errors.push({ field: `${prefix}.url`, message: 'must be an https URL' });
    } else if (isForbiddenSourceUrl(url)) {
      errors.push({
        field: `${prefix}.url`,
        message: 'このサイト・手元のサーバー・このリポジトリは出典にできません（公式ドキュメントを使ってください）',
      });
    }

    const checkedTime = typeof source.checked_at === 'string' ? parseDate(source.checked_at) : null;
    if (checkedTime === null) {
      errors.push({ field: `${prefix}.checked_at`, message: 'must be a date in YYYY-MM-DD format' });
    } else if (todayTime !== null && checkedTime > todayTime) {
      errors.push({ field: `${prefix}.checked_at`, message: `must not be in the future (today: ${today})` });
    } else if (todayTime !== null && todayTime - checkedTime > SOURCE_MAX_AGE_DAYS * DAY_MS) {
      errors.push({
        field: `${prefix}.checked_at`,
        message: `is more than ${SOURCE_MAX_AGE_DAYS} days ago (today: ${today})。ページを開き直して確かめてください`,
      });
    }

    if (typeof source.quote !== 'string' || collapseWhitespace(source.quote) === '') {
      errors.push({ field: `${prefix}.quote`, message: 'must be a non-blank string' });
    } else {
      const length = [...collapseWhitespace(source.quote)].length;
      if (length < QUOTE_MIN_LENGTH || length > QUOTE_MAX_LENGTH) {
        errors.push({
          field: `${prefix}.quote`,
          message: `must be ${QUOTE_MIN_LENGTH} to ${QUOTE_MAX_LENGTH} characters (got ${length})`,
        });
      }
    }

    if (!Array.isArray(source.supports) || source.supports.length === 0) {
      errors.push({ field: `${prefix}.supports`, message: 'must be an array with at least one item' });
      return;
    }
    const seen = new Set();
    source.supports.forEach((value, supportIndex) => {
      const field = `${prefix}.supports[${supportIndex}]`;
      const match = typeof value === 'string' ? SUPPORT_CHOICE_PATTERN.exec(value) : null;
      const valid =
        value === 'explanation' || (match !== null && (choiceCount === null || Number(match[1]) < choiceCount));
      if (!valid) {
        const range = choiceCount ? `choices[0]〜choices[${choiceCount - 1}]` : 'choices[i]';
        errors.push({ field, message: `must be ${range} or explanation` });
        return;
      }
      if (seen.has(value)) {
        errors.push({ field, message: `duplicate value ${value}` });
        return;
      }
      seen.add(value);
      supported.add(value);
    });
  });

  const missing = [];
  for (let i = 0; i < (choiceCount ?? 0); i++) {
    if (!supported.has(`choices[${i}]`)) missing.push(`choices[${i}]`);
  }
  if (!supported.has('explanation')) missing.push('explanation');
  for (const target of missing) {
    errors.push({
      field: 'sources',
      message: `${target} の根拠がありません（いずれかの source の supports に入れてください）`,
    });
  }
  return errors;
}

/** 各問題から sources を取り除いた、APIに送る本文を作る。形が想定外の部分はそのまま残す */
export function stripSources(raw) {
  if (!isPlainObject(raw) || !Array.isArray(raw.quizzes)) return raw;

  return {
    ...raw,
    quizzes: raw.quizzes.map((quiz) => {
      if (!isPlainObject(quiz)) return quiz;
      const rest = { ...quiz };
      delete rest.sources;
      return rest;
    }),
  };
}

/**
 * 入力ファイルの内容を検証する。
 * errors は API の検証エラーと同じ形（quiz_index・slug・field・message）で、何問目の順に並べる。
 * body は sources を取り除いた送信用の本文で、errors が空のときだけ返す。
 * today は checked_at の判定に使う今日の日付（YYYY-MM-DD）
 */
export function validateQuizFile(raw, { today = localToday() } = {}) {
  const errors = [];

  if (isPlainObject(raw) && Array.isArray(raw.quizzes)) {
    raw.quizzes.forEach((quiz, index) => {
      if (!isPlainObject(quiz)) return;
      const slug = typeof quiz.slug === 'string' ? quiz.slug : null;
      const choiceCount = Array.isArray(quiz.choices) ? quiz.choices.length : null;
      for (const error of validateSources(quiz.sources, { choiceCount, today })) {
        errors.push({ quiz_index: index, slug, ...error });
      }
    });
  }

  const body = stripSources(raw);
  const result = validateAgentQuizCreateBody(body);
  if (!result.ok) errors.push(...result.errors);

  if (isPlainObject(raw) && typeof raw.category === 'string' && raw.category !== '' && !isAgentCreateCategoryAllowed(raw.category)) {
    errors.push({
      quiz_index: null,
      slug: null,
      field: 'category',
      message: `is not allowed (allowed: ${AGENT_CREATE_ALLOWED_CATEGORIES.join(', ')})`,
    });
  }

  if (errors.length === 0) {
    const bytes = Buffer.byteLength(JSON.stringify(body), 'utf8');
    if (bytes > AGENT_QUIZ_CREATE_MAX_BODY_BYTES) {
      errors.push({
        quiz_index: null,
        slug: null,
        field: '',
        message: `request body is ${bytes} bytes (max ${AGENT_QUIZ_CREATE_MAX_BODY_BYTES})`,
      });
    }
  }

  const order = (error) => (error.quiz_index === null ? -1 : error.quiz_index);
  const sorted = errors
    .map((error, position) => ({ error, position }))
    .sort((a, b) => order(a.error) - order(b.error) || a.position - b.position)
    .map(({ error }) => error);

  return sorted.length === 0 ? { errors: [], body } : { errors: sorted, body: null };
}

/** 検証エラーを、問題ごとにまとめた表示用の文字列にする */
export function formatValidationErrors(errors) {
  const lines = [`検証エラーが ${errors.length} 件あります。`];
  let currentIndex;

  for (const error of errors) {
    if (error.quiz_index !== currentIndex) {
      currentIndex = error.quiz_index;
      if (currentIndex === null) {
        lines.push('リクエスト全体:');
      } else {
        lines.push(`quizzes[${currentIndex}]${error.slug ? ` (${error.slug})` : ''}:`);
      }
    }
    lines.push(`  - ${error.field || '(全体)'}: ${error.message}`);
  }
  return lines.join('\n');
}

/** 入力ファイルを読み、JSON として解析する。失敗したら CliError を投げる */
export async function readQuizFile(filePath) {
  let text;
  try {
    text = await readFile(filePath, 'utf8');
  } catch (error) {
    const code = typeof error?.code === 'string' ? `（${error.code}）` : '';
    throw new CliError(`ファイルを読めませんでした${code}: ${filePath}`);
  }

  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new CliError(`JSONとして読めません: ${filePath}: ${error.message}`);
  }
}

/**
 * ファイルを読んで検証し、ファイルの内容（raw）と送信用の本文（body）を返す。
 * エラーがあれば一覧を CliError で投げる
 */
export async function loadAndValidateQuizFile(filePath, options) {
  const raw = await readQuizFile(filePath);
  const { errors, body } = validateQuizFile(raw, options);
  if (errors.length > 0) {
    throw new CliError(formatValidationErrors(errors));
  }
  return { raw, body };
}
