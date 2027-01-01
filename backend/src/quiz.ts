import { GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';

import {
  type AgentQuizCreateInput,
  type AgentQuizRef,
  type ExistingQuizForComparison,
  type SlugConflict,
  findDuplicateQuestions,
  findUnknownTagErrors,
  judgeDailyLimit,
  judgeSlugConflicts,
} from '../../src/lib/server/agentQuizCreateRules.ts';
import { isTiptapDoc, toPlainText } from '../../src/lib/quizContent.ts';
import { QUIZ_TABLE, TransactFailed, type TransactStep, allocateIds, backoff, batchGet, db, queryAll, transact } from './db.ts';

export interface Choice { id: number; choice_text: string; is_correct: boolean; display_order?: number }
export interface Tag { id: number; slug: string; name: string }
export interface Category { id: number; slug: string; category_name: string; description: string | null; display_order: number | null; thumbnail_path?: string | null; author_id?: number; deletedAt?: string }

/** quiz テーブルの本体の行。タグは名前の変更に備えて番号だけを持つ */
export interface QuizItem {
  id: number;
  slug: string;
  categoryId: number;
  authorId: number;
  question: string;
  explanation: string | null;
  choices: Choice[];
  tagIds: number[];
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  version: number;
}

export interface QuizInput {
  category_id: number;
  slug: string;
  question: string;
  explanation?: string | null;
  choices: { choice_text: string; is_correct: boolean; display_order?: number }[];
  tags?: string[];
}

export class QuizError extends Error {
  constructor(readonly kind: 'not_found' | 'slug_conflict' | 'category_not_found' | 'tag_not_found' | 'invalid' | 'busy', message: string = kind) {
    super(message);
  }
}

const MAX_ATTEMPTS = 10;
export const AGENT_AUTHOR_ID = 3;
const RECENT_COMPACT_AT = 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (id: number) => String(id).padStart(10, '0');
export const keys = {
  quiz: (id: number) => ({ pk: `QUIZ#${id}`, sk: 'META' }),
  slug: (slug: string) => ({ pk: `SLUG#${slug.toLowerCase()}`, sk: 'SLUG' }),
  listing: (categoryId: number, id: number) => ({ pk: `CATQUIZ#${categoryId}`, sk: pad(id) }),
  category: (id: number) => ({ pk: 'CATEGORY', sk: pad(id) }),
  tag: (id: number) => ({ pk: 'TAG', sk: pad(id) }),
  categorySlug: (slug: string) => ({ pk: `CATEGORYSLUG#${slug.toLowerCase()}`, sk: 'SLUG' }),
  tagSlug: (slug: string) => ({ pk: `TAGSLUG#${slug.toLowerCase()}`, sk: 'SLUG' }),
  agentState: { pk: 'AGENT', sk: 'STATE' },
  counts: { pk: 'COUNTS', sk: 'COUNTS' },
};

/** 一覧の行。解説文は検索（search.ts）のためだけに持つ */
export const toListing = (quiz: QuizItem) => ({
  ...keys.listing(quiz.categoryId, quiz.id),
  id: quiz.id, slug: quiz.slug, question: quiz.question, tagIds: quiz.tagIds,
  createdAt: quiz.createdAt, updatedAt: quiz.updatedAt,
  explanationText: toPlainText(quiz.explanation),
});
export type Listing = ReturnType<typeof toListing>;

export async function getItem<T>(Key: { pk: string; sk: string }): Promise<T | undefined> {
  return (await db.send(new GetCommand({ TableName: QUIZ_TABLE, Key, ConsistentRead: true }))).Item as T | undefined;
}

/** 結果整合（ConsistentRead: false）なら、読み込みの量が半分で済む */
export function queryPk<T>(pk: string, ConsistentRead = true): Promise<T[]> {
  return queryAll<T>({
    TableName: QUIZ_TABLE, ConsistentRead,
    KeyConditionExpression: 'pk = :pk', ExpressionAttributeValues: { ':pk': pk },
  });
}

/**
 * 保存してある問題数（catalog.ts の getCounts）を無効にし、次に読まれたときに数え直させる。
 * 失敗してもクイズの保存は成功しているので、エラーにしない。その場合も期限が切れれば数え直される
 */
export async function invalidateCounts(): Promise<void> {
  try {
    await db.send(new UpdateCommand({
      TableName: QUIZ_TABLE, Key: keys.counts,
      UpdateExpression: 'ADD version :one REMOVE #at',
      ExpressionAttributeNames: { '#at': 'at' }, ExpressionAttributeValues: { ':one': 1 },
    }));
  } catch (error) {
    console.error('Failed to invalidate quiz counts', error);
  }
}

export const getTags = () => queryPk<Tag>('TAG');
export const getCategories = async () => (await queryPk<Category>('CATEGORY')).filter((category) => !category.deletedAt);

async function assertCategory(id: number): Promise<void> {
  const category = await getItem<Category>(keys.category(id));
  if (!category || category.deletedAt) throw new QuizError('category_not_found');
}

export function resolveTags(tagIds: number[], tags: Tag[]): Tag[] {
  return tags
    .filter((tag) => tagIds.includes(tag.id))
    .map(({ id, slug, name }) => ({ id, slug, name }))
    .sort((a, b) => (a.slug < b.slug ? -1 : 1));
}

function toTagIds(slugs: string[], tags: Tag[]): number[] {
  return [...new Set(slugs.map((slug) => {
    const tag = tags.find((candidate) => candidate.slug.toLowerCase() === slug.toLowerCase());
    if (!tag) throw new QuizError('tag_not_found', `Tag not found: ${slug}`);
    return tag.id;
  }))];
}

const sortChoices = (choices: Choice[]): Choice[] =>
  [...choices].sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0) || a.id - b.id);

/** 選択肢の番号はクイズの中だけで一意。画面は選択中の選択肢を区別するためにだけ使う */
const toChoices = (choices: QuizInput['choices']): Choice[] =>
  choices.map((choice, i) => ({
    id: i + 1, choice_text: choice.choice_text, is_correct: choice.is_correct, display_order: choice.display_order ?? i + 1,
  }));

export async function getQuiz(id: number) {
  const [quiz, tags] = await Promise.all([getItem<QuizItem>(keys.quiz(id)), getTags()]);
  if (!quiz || quiz.deletedAt) throw new QuizError('not_found');
  return {
    id: quiz.id, slug: quiz.slug, category_id: quiz.categoryId, question: quiz.question,
    ...(quiz.explanation != null ? { explanation: quiz.explanation } : {}),
    choices: sortChoices(quiz.choices),
    tags: resolveTags(quiz.tagIds, tags),
  };
}

/** 全角・半角と大文字・小文字の違いを無視して比べる */
export const normalize = (text: string) => text.normalize('NFKC').toLowerCase();

export async function getCategoryQuizzes(categoryId: number, { q, tagSlug }: { q?: string; tagSlug?: string } = {}) {
  const [, rows, tags] = await Promise.all([assertCategory(categoryId), queryPk<Listing>(`CATQUIZ#${categoryId}`), getTags()]);
  return rows.map(({ id, slug, question, createdAt, updatedAt, tagIds }) => ({
    id, slug, question, createdAt, updatedAt, tags: resolveTags(tagIds, tags),
  })).filter((quiz) => (!q || normalize(quiz.question).includes(normalize(q)))
    && (!tagSlug || quiz.tags.some((tag) => tag.slug.toLowerCase() === tagSlug.toLowerCase())));
}

/** 復習ページ用。番号で問題をまとめて引く。削除済みの問題は返さない */
export async function getQuizzesByIds(ids: number[]) {
  const [quizzes, categories] = await Promise.all([
    batchGet<QuizItem>(QUIZ_TABLE, [...new Set(ids)].map(keys.quiz)), getCategories(),
  ]);
  return quizzes.filter((quiz) => !quiz.deletedAt).sort((a, b) => a.id - b.id).map((quiz) => {
    const category = categories.find((candidate) => candidate.id === quiz.categoryId);
    return { id: quiz.id, question: quiz.question, category_slug: category?.slug ?? null, category_name: category?.category_name ?? null };
  });
}

export const NOT_EXISTS = 'attribute_not_exists(pk)';
export const put = (label: string, Item: Record<string, unknown>, ConditionExpression?: string): TransactStep =>
  ({ label, op: { Put: { TableName: QUIZ_TABLE, Item, ConditionExpression } } });
export const del = (label: string, Key: Record<string, unknown>): TransactStep => ({ label, op: { Delete: { TableName: QUIZ_TABLE, Key } } });

const createSteps = (quiz: QuizItem): TransactStep[] => [
  put('quiz', { ...keys.quiz(quiz.id), ...quiz }, NOT_EXISTS),
  put('slug', { ...keys.slug(quiz.slug), quizId: quiz.id }, NOT_EXISTS),
  put('listing', toListing(quiz)),
];

/** 版番号が読んだときのままなら保存する。更新と削除で使う */
const saveQuizStep = (quiz: QuizItem): TransactStep => ({
  label: 'quiz',
  op: { Put: {
    TableName: QUIZ_TABLE, Item: { ...keys.quiz(quiz.id), ...quiz, version: quiz.version + 1 },
    ConditionExpression: 'version = :version', ExpressionAttributeValues: { ':version': quiz.version },
  } },
});

interface AgentState { version: number; recent: { id: number; at: string }[] }

async function getAgentState(): Promise<AgentState> {
  const state = await getItem<AgentState>(keys.agentState);
  return { version: state?.version ?? 0, recent: state?.recent ?? [] };
}

/**
 * GET_LOCK の代わり。読んだときから他の登録が割り込んでいれば、版番号が合わずトランザクション全体が取り消される。
 * 直近24時間の登録数もここに持つ。クイズを削除しても減らさない
 */
function agentStateStep(state: AgentState, ids: number[], now: Date): TransactStep {
  const recent = state.recent.filter((entry) => Date.parse(entry.at) >= now.getTime() - DAY_MS);
  return {
    label: 'agentState',
    op: { Put: {
      TableName: QUIZ_TABLE,
      Item: {
        ...keys.agentState, version: state.version + 1,
        recent: [...recent, ...ids.map((id) => ({ id, at: now.toISOString() }))],
      },
      ConditionExpression: 'attribute_not_exists(pk) OR version = :version',
      ExpressionAttributeValues: { ':version': state.version },
    } },
  };
}

/** 競合したら最初から読み直してやり直す。slug の重複はやり直しても解消しないので衝突として返す */
export async function withRetry<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof TransactFailed)) throw error;
      if (error.failed.includes('slug')) throw new QuizError('slug_conflict');
      await backoff(attempt);
    }
  }
  throw new QuizError('busy');
}

export async function createQuiz(authorId: number, input: QuizInput) {
  const [tags] = await Promise.all([getTags(), assertCategory(input.category_id)]);
  const tagIds = toTagIds(input.tags ?? [], tags);
  if (await getItem(keys.slug(input.slug))) throw new QuizError('slug_conflict');
  const id = await allocateIds(QUIZ_TABLE, 'QUIZ');

  await withRetry(async () => {
    const now = new Date();
    const at = now.toISOString();
    const state = authorId === AGENT_AUTHOR_ID ? await getAgentState() : undefined;
    const steps = createSteps({
      id, slug: input.slug, categoryId: input.category_id, authorId, question: input.question,
      explanation: input.explanation || null, choices: toChoices(input.choices), tagIds,
      createdAt: at, updatedAt: at, version: 1,
    });
    // 運営者が管理画面から登録した分も、エージェントの1日の上限に数える（今の動作と同じ）
    // 普段は末尾に足すだけにして同時登録に強くし、記録が増えたときだけ24時間より古い分を消して書き直す
    if (state && state.recent.length >= RECENT_COMPACT_AT) steps.push(agentStateStep(state, [id], now));
    else if (state) steps.push({
      label: 'agentState',
      op: { Update: {
        TableName: QUIZ_TABLE, Key: keys.agentState,
        UpdateExpression: 'SET recent = list_append(if_not_exists(recent, :empty), :entry) ADD version :one',
        ExpressionAttributeValues: { ':empty': [], ':entry': [{ id, at }], ':one': 1 },
      } },
    });
    await transact(steps);
  });
  await invalidateCounts();
  return getQuiz(id);
}

export async function updateQuiz(id: number, input: Partial<QuizInput>) {
  const tagIds = input.tags ? toTagIds(input.tags, await getTags()) : undefined;
  if (input.category_id != null) await assertCategory(input.category_id);

  await withRetry(async () => {
    const current = await getItem<QuizItem>(keys.quiz(id));
    if (!current || current.deletedAt) throw new QuizError('not_found');
    const next: QuizItem = {
      ...current,
      slug: input.slug ?? current.slug,
      categoryId: input.category_id ?? current.categoryId,
      question: input.question ?? current.question,
      explanation: input.explanation ?? current.explanation,
      choices: input.choices?.length ? toChoices(input.choices) : current.choices,
      tagIds: tagIds ?? current.tagIds,
      updatedAt: new Date().toISOString(),
    };
    const steps = [saveQuizStep(next), put('listing', toListing(next))];
    if (next.categoryId !== current.categoryId) steps.push(del('oldListing', keys.listing(current.categoryId, id)));
    if (next.slug.toLowerCase() !== current.slug.toLowerCase()) {
      steps.push(put('slug', { ...keys.slug(next.slug), quizId: id }, NOT_EXISTS), del('oldSlug', keys.slug(current.slug)));
    }
    await transact(steps);
  });
  await invalidateCounts();
  return getQuiz(id);
}

/** 論理削除。slug の予約は残すので、削除したクイズの slug は再利用できない（今のDBの一意キーと同じ） */
export async function deleteQuiz(id: number): Promise<void> {
  await withRetry(async () => {
    const current = await getItem<QuizItem>(keys.quiz(id));
    if (!current || current.deletedAt) throw new QuizError('not_found');
    await transact([
      saveQuizStep({ ...current, deletedAt: new Date().toISOString() }),
      del('listing', keys.listing(current.categoryId, id)),
    ]);
  });
  await invalidateCounts();
}

export type AgentOutcome =
  | { kind: 'category_not_found' }
  | { kind: 'unknown_tags'; errors: ReturnType<typeof findUnknownTagErrors> }
  | { kind: 'already_created'; quizzes: AgentQuizRef[] }
  | { kind: 'slug_conflict'; conflicts: SlugConflict[] }
  | { kind: 'duplicate_question'; duplicates: AgentQuizRef[] }
  | { kind: 'daily_limit_exceeded'; limit: number; used: number; requested: number }
  | { kind: 'created'; quizzes: AgentQuizRef[] };

async function findBySlugs(slugs: string[], tags: Tag[]): Promise<ExistingQuizForComparison[]> {
  const found = await Promise.all(slugs.map(async (slug) => {
    const reserved = await getItem<{ quizId: number }>(keys.slug(slug));
    return reserved ? getItem<QuizItem>(keys.quiz(reserved.quizId)) : undefined;
  }));
  return found.filter((quiz) => quiz !== undefined).map((quiz) => ({
    id: quiz.id, slug: quiz.slug, category_id: quiz.categoryId, question: quiz.question, explanation: quiz.explanation,
    deleted: quiz.deletedAt !== undefined,
    choices: sortChoices(quiz.choices),
    tags: resolveTags(quiz.tagIds, tags).map((tag) => tag.slug),
  }));
}

/** 判定の順番と結果は今の createAgentQuizzes と同じ。判定の関数も今のものをそのまま使う */
export async function createAgentQuizzes(input: AgentQuizCreateInput): Promise<AgentOutcome> {
  const [categories, tags] = await Promise.all([getCategories(), getTags()]);
  const category = categories.find((candidate) => candidate.slug.toLowerCase() === input.category.toLowerCase());
  if (!category) return { kind: 'category_not_found' };
  const errors = findUnknownTagErrors(input.quizzes, tags.map((tag) => tag.slug));
  if (errors.length > 0) return { kind: 'unknown_tags', errors };
  const slugs = input.quizzes.map((quiz) => quiz.slug);

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    // 版番号を最初に読む。このあとの判定中に別の登録が入れば、書き込みが取り消される
    const state = await getAgentState();
    const slugCheck = judgeSlugConflicts(input.quizzes, category.id, await findBySlugs(slugs, tags));
    if (slugCheck.kind === 'already_created') return slugCheck;
    if (slugCheck.kind === 'conflict') return { kind: 'slug_conflict', conflicts: slugCheck.conflicts };

    const duplicates = findDuplicateQuestions(input.quizzes, await queryPk<Listing>(`CATQUIZ#${category.id}`));
    if (duplicates.length > 0) return { kind: 'duplicate_question', duplicates };

    const now = new Date();
    const used = state.recent.filter((entry) => Date.parse(entry.at) >= now.getTime() - DAY_MS).length;
    const daily = judgeDailyLimit(used, input.quizzes.length);
    if (!daily.allowed) return { kind: 'daily_limit_exceeded', limit: daily.limit, used: daily.used, requested: daily.requested };

    const firstId = await allocateIds(QUIZ_TABLE, 'QUIZ', input.quizzes.length);
    const at = now.toISOString();
    const items = input.quizzes.map((quiz, i): QuizItem => ({
      id: firstId + i, slug: quiz.slug, categoryId: category.id, authorId: AGENT_AUTHOR_ID,
      question: quiz.question, explanation: quiz.explanation,
      choices: toChoices(quiz.choices.map((choice) => ({ choice_text: choice.text, is_correct: choice.is_correct }))),
      tagIds: toTagIds(quiz.tags, tags), createdAt: at, updatedAt: at, version: 1,
    }));
    try {
      await transact([...items.flatMap(createSteps), agentStateStep(state, items.map((item) => item.id), now)]);
      await invalidateCounts();
      return { kind: 'created', quizzes: items.map(({ slug, id }) => ({ slug, id })) };
    } catch (error) {
      // slug の衝突でも、先頭から判定し直せば already_created か slug_conflict のどちらかになる
      if (!(error instanceof TransactFailed)) throw error;
      await backoff(attempt);
    }
  }
  throw new QuizError('busy');
}

/** エージェント用の一覧。解説文と選択肢も返すので、本体を1問ずつ読む */
export async function listAgentQuizzes(categoryId: number, afterId: number, limit: number) {
  const [listings, tags] = await Promise.all([queryPk<Listing>(`CATQUIZ#${categoryId}`), getTags()]);
  const rest = listings.filter((row) => row.id > afterId);
  const items = await Promise.all(rest.slice(0, limit).map((row) => getItem<QuizItem>(keys.quiz(row.id))));
  const quizzes = items.filter((quiz) => quiz !== undefined && !quiz.deletedAt).map((quiz) => {
    const choices = sortChoices(quiz!.choices).map((choice) => ({ ...choice, display_order: choice.display_order ?? null }));
    return {
      id: quiz!.id, slug: quiz!.slug, question: quiz!.question, question_format: 'plain_text' as const, choices,
      correct_choice_ids: choices.filter((choice) => choice.is_correct).map((choice) => choice.id),
      explanation: quiz!.explanation,
      explanation_format: quiz!.explanation === null ? null : isTiptapDoc(quiz!.explanation) ? 'tiptap_json' as const : 'plain_text' as const,
      tags: resolveTags(quiz!.tagIds, tags).map(({ slug, name }) => ({ slug, name })),
      created_at: quiz!.createdAt, updated_at: quiz!.updatedAt,
    };
  });
  // 読んでいる間に削除された問題があっても打ち切らないよう、返した問題ではなく一覧の位置から続ける
  return { quizzes, nextAfterId: rest.length > limit ? rest[limit - 1]!.id : null };
}
