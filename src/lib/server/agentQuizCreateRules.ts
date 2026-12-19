/**
 * POST /api/agent/quizzes の入力検証と、登録前後の判定（1日の上限を含む。純粋関数）。
 *
 * scripts/tests と scripts/quiz-validate.mjs・quiz-add.mjs から Node の型除去で直接読み込むため、
 * `@/` エイリアスや拡張子なしの相対 import を使わない。
 * 型の自動変換はしない。想定外の値はすべてエラーにする。
 * 詳細は docs/technical/agent-quiz-api.md の「実装済み: 作成」。
 */

/** エージェントが作成できるカテゴリー。本番の環境変数は増やさず、ここで管理する */
export const AGENT_CREATE_ALLOWED_CATEGORIES: readonly string[] = ['aws-basic'];

export const AGENT_QUIZ_CREATE_MAX_BODY_BYTES = 512 * 1024;
export const AGENT_QUIZ_CREATE_MAX_QUIZZES = 50;

export const AGENT_QUIZ_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const AGENT_QUIZ_SLUG_MAX_LENGTH = 100;
export const AGENT_QUIZ_QUESTION_MAX_LENGTH = 2000;
export const AGENT_QUIZ_CHOICE_TEXT_MAX_LENGTH = 500;
export const AGENT_QUIZ_EXPLANATION_MAX_LENGTH = 10000;
export const AGENT_QUIZ_MIN_CHOICES = 2;
export const AGENT_QUIZ_MAX_CHOICES = 6;
export const AGENT_QUIZ_MAX_TAGS = 10;

const CATEGORY_SLUG_MAX_LENGTH = 255;

/** quiz.slug の一意キー（db/migrations/00000000_baseline.sql） */
export const QUIZ_SLUG_UNIQUE_KEY = 'IDX_80e0595aa5572aca26e681ee1e';

const BODY_KEYS = ['category', 'quizzes'];
const QUIZ_KEYS = ['slug', 'question', 'choices', 'explanation', 'tags'];
const CHOICE_KEYS = ['text', 'is_correct'];

export interface AgentQuizInputChoice {
  text: string;
  is_correct: boolean;
}

export interface AgentQuizInput {
  slug: string;
  question: string;
  choices: AgentQuizInputChoice[];
  explanation: string;
  tags: string[];
}

export interface AgentQuizCreateInput {
  category: string;
  quizzes: AgentQuizInput[];
}

export interface AgentQuizValidationError {
  /** 何問目か（0始まり）。リクエスト全体の誤りなら null */
  quiz_index: number | null;
  /** その問題の slug。文字列でなければ null */
  slug: string | null;
  /** 問題の中の項目（例: `choices[1].is_correct`）。問題全体の誤りなら空文字列 */
  field: string;
  message: string;
}

export type AgentQuizCreateValidationResult =
  | { ok: true; value: AgentQuizCreateInput }
  | { ok: false; errors: AgentQuizValidationError[] };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 文字数（サロゲートペアを1文字と数える） */
function countChars(value: string): number {
  return Array.from(value).length;
}

function unknownKeys(value: Record<string, unknown>, allowed: string[]): string[] {
  return Object.keys(value).filter((key) => !allowed.includes(key));
}

/**
 * 問題文の重複判定に使う正規化。前後の空白を除き、連続する空白・改行を1つの半角スペースにする。
 * 保存する値には使わない
 */
export function normalizeQuestionText(question: string): string {
  return question.trim().replace(/\s+/g, ' ');
}

export function isAgentCreateCategoryAllowed(category: string): boolean {
  return AGENT_CREATE_ALLOWED_CATEGORIES.includes(category);
}

/** 空白だけでなく、上限以下の文字列なら null、そうでなければエラーメッセージ */
function checkText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return 'must be a string';
  if (value.trim() === '') return 'must not be empty or whitespace only';
  if (countChars(value) > maxLength) return `must be at most ${maxLength} characters`;
  return null;
}

function checkSlug(value: unknown): string | null {
  if (typeof value !== 'string') return 'must be a string';
  if (value.length > AGENT_QUIZ_SLUG_MAX_LENGTH) {
    return `must be at most ${AGENT_QUIZ_SLUG_MAX_LENGTH} characters`;
  }
  if (!AGENT_QUIZ_SLUG_PATTERN.test(value)) {
    return 'must match ^[a-z0-9]+(-[a-z0-9]+)*$ (lowercase letters, digits and single hyphens)';
  }
  return null;
}

function validateQuiz(raw: unknown, index: number): {
  errors: AgentQuizValidationError[];
  quiz: AgentQuizInput | null;
} {
  const errors: AgentQuizValidationError[] = [];

  if (!isPlainObject(raw)) {
    return {
      errors: [{ quiz_index: index, slug: null, field: '', message: 'must be an object' }],
      quiz: null,
    };
  }

  const slug = typeof raw.slug === 'string' ? raw.slug : null;
  const push = (field: string, message: string) => {
    errors.push({ quiz_index: index, slug, field, message });
  };

  for (const key of unknownKeys(raw, QUIZ_KEYS)) {
    push(key, 'unknown property');
  }

  if (!('slug' in raw)) {
    push('slug', 'is required');
  } else {
    const message = checkSlug(raw.slug);
    if (message) push('slug', message);
  }

  if (!('question' in raw)) {
    push('question', 'is required');
  } else {
    const message = checkText(raw.question, AGENT_QUIZ_QUESTION_MAX_LENGTH);
    if (message) push('question', message);
  }

  if (!('explanation' in raw)) {
    push('explanation', 'is required');
  } else {
    const message = checkText(raw.explanation, AGENT_QUIZ_EXPLANATION_MAX_LENGTH);
    if (message) push('explanation', message);
  }

  if (!('choices' in raw)) {
    push('choices', 'is required');
  } else if (!Array.isArray(raw.choices)) {
    push('choices', 'must be an array');
  } else if (
    raw.choices.length < AGENT_QUIZ_MIN_CHOICES ||
    raw.choices.length > AGENT_QUIZ_MAX_CHOICES
  ) {
    push(
      'choices',
      `must have between ${AGENT_QUIZ_MIN_CHOICES} and ${AGENT_QUIZ_MAX_CHOICES} items`,
    );
  } else {
    const seenTexts = new Map<string, number>();
    let correctCount = 0;
    let allFlagsValid = true;

    raw.choices.forEach((choice: unknown, choiceIndex: number) => {
      const prefix = `choices[${choiceIndex}]`;
      if (!isPlainObject(choice)) {
        push(prefix, 'must be an object');
        allFlagsValid = false;
        return;
      }

      for (const key of unknownKeys(choice, CHOICE_KEYS)) {
        push(`${prefix}.${key}`, 'unknown property');
      }

      if (!('text' in choice)) {
        push(`${prefix}.text`, 'is required');
      } else {
        const message = checkText(choice.text, AGENT_QUIZ_CHOICE_TEXT_MAX_LENGTH);
        if (message) {
          push(`${prefix}.text`, message);
        } else {
          const key = (choice.text as string).trim();
          const firstIndex = seenTexts.get(key);
          if (firstIndex !== undefined) {
            push(`${prefix}.text`, `duplicates choices[${firstIndex}].text`);
          } else {
            seenTexts.set(key, choiceIndex);
          }
        }
      }

      if (!('is_correct' in choice)) {
        push(`${prefix}.is_correct`, 'is required');
        allFlagsValid = false;
      } else if (typeof choice.is_correct !== 'boolean') {
        push(`${prefix}.is_correct`, 'must be a boolean (true or false)');
        allFlagsValid = false;
      } else if (choice.is_correct) {
        correctCount++;
      }
    });

    if (allFlagsValid && correctCount !== 1) {
      push('choices', `must have exactly one correct choice (found ${correctCount})`);
    }
  }

  if ('tags' in raw) {
    if (!Array.isArray(raw.tags)) {
      push('tags', 'must be an array');
    } else if (raw.tags.length > AGENT_QUIZ_MAX_TAGS) {
      push('tags', `must have at most ${AGENT_QUIZ_MAX_TAGS} items`);
    } else {
      const seenTags = new Map<string, number>();
      raw.tags.forEach((tag: unknown, tagIndex: number) => {
        const message = checkSlug(tag);
        if (message) {
          push(`tags[${tagIndex}]`, message);
          return;
        }
        const firstIndex = seenTags.get(tag as string);
        if (firstIndex !== undefined) {
          push(`tags[${tagIndex}]`, `duplicates tags[${firstIndex}]`);
        } else {
          seenTags.set(tag as string, tagIndex);
        }
      });
    }
  }

  if (errors.length > 0) {
    return { errors, quiz: null };
  }

  const choices = raw.choices as { text: string; is_correct: boolean }[];
  return {
    errors,
    quiz: {
      slug: raw.slug as string,
      question: raw.question as string,
      choices: choices.map((choice) => ({ text: choice.text, is_correct: choice.is_correct })),
      explanation: raw.explanation as string,
      tags: Array.isArray(raw.tags) ? [...(raw.tags as string[])] : [],
    },
  };
}

/**
 * リクエスト本文を検証する。DBを見なくてできる確認だけを行う
 * （カテゴリーの許可は isAgentCreateCategoryAllowed、タグの存在は findUnknownTagErrors）。
 * 値は前後の空白も含めて受け取ったまま返す
 */
export function validateAgentQuizCreateBody(body: unknown): AgentQuizCreateValidationResult {
  if (!isPlainObject(body)) {
    return {
      ok: false,
      errors: [{ quiz_index: null, slug: null, field: '', message: 'body must be a JSON object' }],
    };
  }

  const errors: AgentQuizValidationError[] = [];
  const pushTop = (field: string, message: string) => {
    errors.push({ quiz_index: null, slug: null, field, message });
  };

  for (const key of unknownKeys(body, BODY_KEYS)) {
    pushTop(key, 'unknown property');
  }

  if (!('category' in body)) {
    pushTop('category', 'is required');
  } else if (typeof body.category !== 'string' || body.category === '') {
    pushTop('category', 'must be a non-empty string');
  } else if (body.category.length > CATEGORY_SLUG_MAX_LENGTH) {
    pushTop('category', 'is too long');
  }

  const quizzes: AgentQuizInput[] = [];

  if (!('quizzes' in body)) {
    pushTop('quizzes', 'is required');
  } else if (!Array.isArray(body.quizzes)) {
    pushTop('quizzes', 'must be an array');
  } else if (
    body.quizzes.length < 1 ||
    body.quizzes.length > AGENT_QUIZ_CREATE_MAX_QUIZZES
  ) {
    pushTop('quizzes', `must have between 1 and ${AGENT_QUIZ_CREATE_MAX_QUIZZES} items`);
  } else {
    const seenSlugs = new Map<string, number>();
    const seenQuestions = new Map<string, number>();

    body.quizzes.forEach((raw: unknown, index: number) => {
      const result = validateQuiz(raw, index);
      errors.push(...result.errors);

      // 個々の項目が正しい問題どうしでだけ、リクエスト内の重複を調べる
      const quiz = result.quiz;
      if (!quiz) return;
      quizzes.push(quiz);

      const firstSlugIndex = seenSlugs.get(quiz.slug);
      if (firstSlugIndex !== undefined) {
        errors.push({
          quiz_index: index,
          slug: quiz.slug,
          field: 'slug',
          message: `duplicates quizzes[${firstSlugIndex}].slug in this request`,
        });
      } else {
        seenSlugs.set(quiz.slug, index);
      }

      const normalized = normalizeQuestionText(quiz.question);
      const firstQuestionIndex = seenQuestions.get(normalized);
      if (firstQuestionIndex !== undefined) {
        errors.push({
          quiz_index: index,
          slug: quiz.slug,
          field: 'question',
          message: `duplicates quizzes[${firstQuestionIndex}].question in this request`,
        });
      } else {
        seenQuestions.set(normalized, index);
      }
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, value: { category: body.category as string, quizzes } };
}

/**
 * quiz_tag に存在しないタグのエラーを返す。knownTagSlugs はDBにあるタグのslug。
 * DBの照合順序は大文字と小文字を区別しないので、小文字にそろえて比べる
 */
export function findUnknownTagErrors(
  quizzes: AgentQuizInput[],
  knownTagSlugs: Iterable<string>,
): AgentQuizValidationError[] {
  const known = new Set(Array.from(knownTagSlugs, (slug) => slug.toLowerCase()));
  const errors: AgentQuizValidationError[] = [];

  quizzes.forEach((quiz, index) => {
    quiz.tags.forEach((tag, tagIndex) => {
      if (!known.has(tag.toLowerCase())) {
        errors.push({
          quiz_index: index,
          slug: quiz.slug,
          field: `tags[${tagIndex}]`,
          message: `tag does not exist: ${tag}`,
        });
      }
    });
  });

  return errors;
}

/** slug が衝突した既存の問題。削除済みの行も含む */
export interface ExistingQuizForComparison {
  id: number;
  slug: string;
  category_id: number;
  question: string;
  explanation: string | null;
  deleted: boolean;
  /** 表示順（display_order、id の順） */
  choices: { choice_text: string; is_correct: boolean }[];
  tags: string[];
}

export type SlugConflictState = 'same' | 'different' | 'deleted';

export interface AgentQuizRef {
  slug: string;
  id: number;
}

export interface SlugConflict {
  slug: string;
  state: SlugConflictState;
  id: number;
}

export type SlugCheckResult =
  | { kind: 'none' }
  | { kind: 'already_created'; quizzes: AgentQuizRef[] }
  | { kind: 'conflict'; conflicts: SlugConflict[] };

/** 保存されている値と完全に一致するか（正規化しない） */
function isSameContent(
  quiz: AgentQuizInput,
  categoryId: number,
  existing: ExistingQuizForComparison,
): boolean {
  if (existing.category_id !== categoryId) return false;
  if (existing.question !== quiz.question) return false;
  if (existing.explanation !== quiz.explanation) return false;

  if (existing.choices.length !== quiz.choices.length) return false;
  for (const [i, choice] of quiz.choices.entries()) {
    const stored = existing.choices[i];
    if (!stored || stored.choice_text !== choice.text || stored.is_correct !== choice.is_correct) {
      return false;
    }
  }

  const requestTags = [...new Set(quiz.tags)].sort();
  const storedTags = [...new Set(existing.tags)].sort();
  return (
    requestTags.length === storedTags.length &&
    requestTags.every((tag, i) => tag === storedTags[i])
  );
}

/**
 * 対策A。slug が既存の問題と衝突したときの扱いを決める。
 * - 1問も衝突しない: none
 * - 全問が衝突し、全問が削除されておらず内容も一致: already_created（前回の送信が成功していた）
 * - それ以外で1問でも衝突: conflict（衝突した問題だけを状態付きで返す）
 *
 * DBの照合順序は大文字と小文字を区別しないので、既存の slug は小文字にして照合する
 */
export function judgeSlugConflicts(
  quizzes: AgentQuizInput[],
  categoryId: number,
  existing: ExistingQuizForComparison[],
): SlugCheckResult {
  const existingBySlug = new Map(existing.map((row) => [row.slug.toLowerCase(), row]));
  const conflicts: SlugConflict[] = [];

  for (const quiz of quizzes) {
    const row = existingBySlug.get(quiz.slug.toLowerCase());
    if (!row) continue;

    const state: SlugConflictState = row.deleted
      ? 'deleted'
      : isSameContent(quiz, categoryId, row)
        ? 'same'
        : 'different';
    conflicts.push({ slug: quiz.slug, state, id: row.id });
  }

  if (conflicts.length === 0) {
    return { kind: 'none' };
  }

  if (conflicts.length === quizzes.length && conflicts.every((c) => c.state === 'same')) {
    return {
      kind: 'already_created',
      quizzes: conflicts.map((c) => ({ slug: c.slug, id: c.id })),
    };
  }

  return { kind: 'conflict', conflicts };
}

/**
 * 同じカテゴリーの論理削除されていない既存問題と、正規化した問題文が一致するものを返す
 */
export function findDuplicateQuestions(
  quizzes: AgentQuizInput[],
  existing: { id: number; question: string }[],
): { slug: string; id: number }[] {
  const existingByQuestion = new Map<string, number>();
  for (const row of existing) {
    const key = normalizeQuestionText(row.question);
    if (!existingByQuestion.has(key)) existingByQuestion.set(key, row.id);
  }

  const duplicates: { slug: string; id: number }[] = [];
  for (const quiz of quizzes) {
    const id = existingByQuestion.get(normalizeQuestionText(quiz.question));
    if (id !== undefined) duplicates.push({ slug: quiz.slug, id });
  }
  return duplicates;
}

/**
 * 直近24時間に登録できる問題数の上限。
 * 数えるのは quiz.author_id が AGENT_QUIZ_AUTHOR_ID（agentQuizCreate.ts）の問題で、論理削除済みも含む
 * （削除しても枠は戻らない）。管理画面から運営者が手で登録した問題も同じ author_id なので、この枠に含まれる
 */
export const AGENT_QUIZ_DAILY_LIMIT = 100;

export type DailyLimitCheck =
  | { allowed: true }
  | { allowed: false; limit: number; used: number; requested: number };

/** 直近24時間の登録数 used に今回の件数 requested を足して上限を超えるなら、登録しない */
export function judgeDailyLimit(
  used: number,
  requested: number,
  limit: number = AGENT_QUIZ_DAILY_LIMIT,
): DailyLimitCheck {
  if (used + requested > limit) return { allowed: false, limit, used, requested };
  return { allowed: true };
}

/**
 * 対策B。MySQL の 1062（ER_DUP_ENTRY）のうち、quiz.slug の一意キーによるものなら true。
 * MySQL 8 のメッセージは `for key 'quiz.<キー名>'`、5.7 以前は `for key '<キー名>'`
 */
export function isQuizSlugDuplicateError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;

  const { errno, code, sqlMessage, message } = error as Record<string, unknown>;
  if (errno !== 1062 && code !== 'ER_DUP_ENTRY') return false;

  const text = typeof sqlMessage === 'string' ? sqlMessage : typeof message === 'string' ? message : '';
  return new RegExp(`for key '(?:quiz\\.)?${QUIZ_SLUG_UNIQUE_KEY}'$`).test(text);
}
