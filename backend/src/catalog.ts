import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { PutCommand } from '@aws-sdk/lib-dynamodb';

import { QUIZ_TABLE, type TransactStep, allocateIds, db, transact } from './db.ts';
import {
  type Category, type Listing, NOT_EXISTS, type QuizInput, QuizError, type QuizItem, type Tag,
  createQuiz, del, getCategories, getItem, getTags, invalidateCounts, keys, put, queryPk, updateQuiz, withRetry,
} from './quiz.ts';

/** 全カテゴリーの一覧用の行。全問を読むので、読み込みの量が大きい（418問で約30） */
async function getAllListings() {
  const categories = await getCategories();
  return (await Promise.all(categories.map((category) => queryPk<Listing>(`CATQUIZ#${category.id}`)))).flat();
}

interface Counts { categories: Record<string, number>; tags: Record<string, number> }
export const COUNTS_TTL_MS = 5 * 60_000;
const COUNTS_RETRY_MS = 60_000;
const THROTTLED = new Set(['ProvisionedThroughputExceededException', 'ThrottlingException', 'RequestLimitExceeded']);

/** 削除済みのカテゴリーとクイズは数えない（今のMySQL版は、削除済みのクイズも数えている） */
async function countQuizzes(): Promise<Counts> {
  const counts: Counts = { categories: {}, tags: {} };
  for (const { pk, tagIds } of await getAllListings()) {
    const categoryId = pk.slice('CATQUIZ#'.length);
    counts.categories[categoryId] = (counts.categories[categoryId] ?? 0) + 1;
    for (const tagId of tagIds) counts.tags[tagId] = (counts.tags[tagId] ?? 0) + 1;
  }
  return counts;
}

/**
 * 表示のたびに全問を読まないよう、数えた結果を1行に保存して使い回す。クイズが変わると invalidateCounts が at を消す。
 * 数え直しの間に別の変更や数え直しがあれば、version が変わっているので保存されない
 */
export async function getCounts(now = Date.now()): Promise<Counts> {
  const saved = await getItem<Partial<Counts> & { version: number; at?: number }>(keys.counts);
  const old = saved?.categories && saved.tags ? { categories: saved.categories, tags: saved.tags } : undefined;
  if (old && saved?.at && now - saved.at < COUNTS_TTL_MS) return old;

  let counts: Counts;
  let at = now;
  try {
    counts = await countQuizzes();
  } catch (error) {
    if (!old || !(error instanceof Error) || !THROTTLED.has(error.name)) throw error;
    // 読み込みの上限を超えたら、古い数を1分だけ使う。続けて数え直すと、クイズの表示まで断られるため
    counts = old;
    at = now - COUNTS_TTL_MS + COUNTS_RETRY_MS;
  }
  try {
    await db.send(new PutCommand({
      TableName: QUIZ_TABLE, Item: { ...keys.counts, ...counts, at, version: (saved?.version ?? 0) + 1 },
      ...(saved
        ? { ConditionExpression: 'version = :version', ExpressionAttributeValues: { ':version': saved.version } }
        : { ConditionExpression: NOT_EXISTS }),
    }));
  } catch (error) {
    if (!(error instanceof ConditionalCheckFailedException)) console.error('Failed to save quiz counts', error);
  }
  return counts;
}

export async function getCategoriesWithCount() {
  const [categories, counts] = await Promise.all([getCategories(), getCounts()]);
  return categories
    .map(({ id, slug, category_name, description, display_order }) => ({ id, slug, category_name, description, display_order, quiz_count: counts.categories[id] ?? 0 }))
    .sort((a, b) => (a.display_order ?? a.id) - (b.display_order ?? b.id) || a.id - b.id);
}

export async function getTagsWithCount() {
  const [tags, counts] = await Promise.all([getTags(), getCounts()]);
  return tags
    .map(({ id, slug, name }) => ({ id, slug, name, quiz_count: counts.tags[id] ?? 0 }))
    .sort((a, b) => (a.slug < b.slug ? -1 : 1));
}

type CategoryInput = Partial<Pick<Category, 'slug' | 'category_name' | 'description' | 'thumbnail_path' | 'display_order'>>;

export async function getCategoryWithCount(id: number) {
  const category = (await getCategoriesWithCount()).find((candidate) => candidate.id === id);
  if (!category) throw new QuizError('category_not_found');
  return category;
}

export async function createCategory(authorId: number, input: CategoryInput): Promise<number> {
  if (!input.slug || !input.category_name) throw new QuizError('invalid', 'slug and category_name are required');
  const id = await allocateIds(QUIZ_TABLE, 'CATEGORY');
  await withRetry(() => transact([
    put('category', {
      ...keys.category(id), id, slug: input.slug, category_name: input.category_name, author_id: authorId,
      description: input.description ?? null, thumbnail_path: input.thumbnail_path ?? null, display_order: input.display_order ?? null,
    }, NOT_EXISTS),
    put('slug', { ...keys.categorySlug(input.slug!), id }, NOT_EXISTS),
  ]));
  return id;
}

/** 読んだときの slug を条件にして保存する。slug の予約の付け替えと食い違わないようにするため */
function replaceSteps(kind: 'category' | 'tag', current: Category | Tag, next: Category | Tag): TransactStep[] {
  const slugKey = kind === 'category' ? keys.categorySlug : keys.tagSlug;
  const names = Object.keys(next).filter((name) => !['pk', 'sk', 'id'].includes(name) && next[name as keyof typeof next] !== undefined);
  const steps: TransactStep[] = [{
    label: kind,
    op: { Update: {
      TableName: QUIZ_TABLE, Key: keys[kind](current.id),
      UpdateExpression: `SET ${names.map((name) => `#${name} = :${name}`).join(', ')}`,
      ConditionExpression: '#slug = :oldSlug AND attribute_not_exists(deletedAt)',
      ExpressionAttributeNames: { ...Object.fromEntries(names.map((name) => [`#${name}`, name])), '#slug': 'slug' },
      ExpressionAttributeValues: { ...Object.fromEntries(names.map((name) => [`:${name}`, next[name as keyof typeof next]])), ':oldSlug': current.slug },
    } },
  }];
  if (next.slug.toLowerCase() !== current.slug.toLowerCase()) {
    steps.push(put('slug', { ...slugKey(next.slug), id: current.id }, NOT_EXISTS), del('oldSlug', slugKey(current.slug)));
  }
  return steps;
}

const defined = <T extends object>(input: T) => Object.fromEntries(Object.entries(input).filter(([, value]) => value != null)) as Partial<T>;

export async function updateCategory(id: number, input: CategoryInput): Promise<void> {
  await withRetry(async () => {
    const current = await getItem<Category>(keys.category(id));
    if (!current || current.deletedAt) throw new QuizError('category_not_found');
    const { slug, category_name, description, thumbnail_path, display_order } = input;
    // 指定された項目だけを書く。同時に別の項目を直した変更を消さないため
    await transact(replaceSteps('category', current, { id, slug: current.slug, ...defined({ slug, category_name, description, thumbnail_path, display_order }) } as Category));
  });
}

/** 論理削除。クイズはそのまま残る（今の動作と同じ） */
export async function deleteCategory(id: number): Promise<void> {
  await withRetry(async () => {
    const current = await getItem<Category>(keys.category(id));
    if (!current || current.deletedAt) throw new QuizError('category_not_found');
    await transact([{ label: 'category', op: { Update: {
      TableName: QUIZ_TABLE, Key: keys.category(id), UpdateExpression: 'SET deletedAt = :now',
      ConditionExpression: 'attribute_exists(pk) AND attribute_not_exists(deletedAt)',
      ExpressionAttributeValues: { ':now': new Date().toISOString() },
    } } }]);
  });
  // このカテゴリーの問題を、タグの問題数からも除く
  await invalidateCounts();
}

export async function createTag(input: { slug?: string; name?: string }): Promise<Tag> {
  const { slug, name } = input;
  if (!slug || !name) throw new QuizError('invalid', 'slug and name are required');
  const id = await allocateIds(QUIZ_TABLE, 'TAG');
  await withRetry(() => transact([
    put('tag', { ...keys.tag(id), id, slug, name }, NOT_EXISTS),
    put('slug', { ...keys.tagSlug(slug), id }, NOT_EXISTS),
  ]));
  return { id, slug, name };
}

export async function updateTag(id: number, input: { slug?: string; name?: string }): Promise<Tag> {
  return withRetry(async () => {
    const current = await getItem<Tag>(keys.tag(id));
    if (!current) throw new QuizError('tag_not_found');
    const changes = defined({ slug: input.slug, name: input.name });
    await transact(replaceSteps('tag', current, { id, slug: current.slug, ...changes } as Tag));
    return { id, slug: current.slug, name: current.name, ...changes };
  });
}

/**
 * タグの行と slug の予約だけを消す。クイズに残った番号は表示時に無視され、番号は再利用しない。
 * クイズを1問ずつ直さないので、付いている問題が何問あっても1回のトランザクションで終わる
 */
export async function deleteTag(id: number): Promise<{ detachedCount: number }> {
  const rows = await getAllListings();
  await withRetry(async () => {
    const current = await getItem<Tag>(keys.tag(id));
    if (!current) throw new QuizError('tag_not_found');
    await transact([
      { label: 'tag', op: { Delete: {
        TableName: QUIZ_TABLE, Key: keys.tag(id), ConditionExpression: '#slug = :slug',
        ExpressionAttributeNames: { '#slug': 'slug' }, ExpressionAttributeValues: { ':slug': current.slug },
      } } },
      del('tagSlug', keys.tagSlug(current.slug)),
    ]);
  });
  return { detachedCount: rows.filter((row) => row.tagIds.includes(id)).length };
}

export type ImportQuiz = Omit<QuizInput, 'category_id'> & { category: string };

/**
 * CSV取り込みのDB処理。今と同じく、slug があれば更新、なければ作成し、失敗した問題だけを errors に入れる。
 * 足りないタグは先に作る（今はクイズと同じトランザクションの中で作っている）
 */
export async function importQuizzes(authorId: number, quizzes: ImportQuiz[]) {
  const categories = new Map((await getCategories()).map((category) => [category.slug, category.id]));
  const known = new Set((await getTags()).map((tag) => tag.slug.toLowerCase()));
  const result = { created: [] as string[], updated: [] as string[], errors: [] as string[], created_tags: [] as string[] };

  for (const { category, ...quiz } of quizzes) {
    const category_id = categories.get(category);
    if (!category_id) { result.errors.push(`${quiz.slug}: カテゴリー "${category}" が見つかりません`); continue; }
    if (quiz.choices.length === 0) { result.errors.push(`${quiz.slug}: 選択肢がありません`); continue; }
    try {
      for (const slug of quiz.tags ?? []) {
        if (known.has(slug.toLowerCase())) continue;
        await createTag({ slug, name: slug });
        known.add(slug.toLowerCase());
        result.created_tags.push(slug);
      }
      const reserved = await getItem<{ quizId: number }>(keys.slug(quiz.slug));
      const existing = reserved && await getItem<QuizItem>(keys.quiz(reserved.quizId));
      if (existing && !existing.deletedAt) {
        await updateQuiz(existing.id, { ...quiz, category_id, slug: undefined, tags: quiz.tags ?? [], explanation: quiz.explanation ?? '' });
        result.updated.push(quiz.slug);
      } else {
        await createQuiz(authorId, { ...quiz, category_id });
        result.created.push(quiz.slug);
      }
    } catch (error) {
      console.error(`Failed to import quiz: ${quiz.slug}`, error);
      result.errors.push(`${quiz.slug}: インポートに失敗しました`);
    }
  }
  return result;
}
