// quiz:validate・quiz:add の入力ファイルの検証。
//
// ファイルの形は POST /api/agent/quizzes のリクエスト本文と同じで、各問題に sources（出典）を必須で足したもの。
// sources は手元の記録用で、送信時には取り除く（DBには保存しない）。
// 検証はサーバーと同じ関数（src/lib/server/agentQuizCreateRules.ts）で行い、DBを見なくてできるものはすべてここで確かめる。
// ネットワークには接続しない。
import { readFile } from 'node:fs/promises';
import {
  AGENT_CREATE_ALLOWED_CATEGORIES,
  AGENT_QUIZ_CREATE_MAX_BODY_BYTES,
  isAgentCreateCategoryAllowed,
  validateAgentQuizCreateBody,
} from '../../src/lib/server/agentQuizCreateRules.ts';
import { CliError, isPlainObject } from './quiz-agent.mjs';

const SOURCE_KEYS = ['url', 'checked_at'];
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function isValidDate(value) {
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const [, year, month, day] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** 1問分の sources を検証し、{ field, message } の配列を返す */
export function validateSources(sources) {
  if (sources === undefined) {
    return [{ field: 'sources', message: 'is required (出典の公式ドキュメントURLと確認日)' }];
  }
  if (!Array.isArray(sources) || sources.length === 0) {
    return [{ field: 'sources', message: 'must be an array with at least one item' }];
  }

  const errors = [];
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
    }

    if (typeof source.checked_at !== 'string' || !isValidDate(source.checked_at)) {
      errors.push({ field: `${prefix}.checked_at`, message: 'must be a date in YYYY-MM-DD format' });
    }
  });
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
 * body は sources を取り除いた送信用の本文で、errors が空のときだけ返す
 */
export function validateQuizFile(raw) {
  const errors = [];

  if (isPlainObject(raw) && Array.isArray(raw.quizzes)) {
    raw.quizzes.forEach((quiz, index) => {
      if (!isPlainObject(quiz)) return;
      const slug = typeof quiz.slug === 'string' ? quiz.slug : null;
      for (const error of validateSources(quiz.sources)) {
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

/** ファイルを読んで検証し、送信用の本文を返す。エラーがあれば一覧を CliError で投げる */
export async function loadAndValidateQuizFile(filePath) {
  const raw = await readQuizFile(filePath);
  const { errors, body } = validateQuizFile(raw);
  if (errors.length > 0) {
    throw new CliError(formatValidationErrors(errors));
  }
  return body;
}
