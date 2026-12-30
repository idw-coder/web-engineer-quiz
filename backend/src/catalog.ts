import { QUIZ_TABLE, type TransactStep, allocateIds, transact } from './db.ts';
import {
  type Category, type Listing, NOT_EXISTS, type QuizInput, QuizError, type QuizItem, type Tag,
  createQuiz, del, getCategories, getItem, getTags, keys, put, queryPk, updateQuiz, withRetry,
} from './quiz.ts';

/** 全カテゴリーの一覧用の行。管理画面と検索用JSONの書き出しで使う */
export async function getAllListings() {
  const categories = await getCategories();
  const rows = await Promise.all(categories.map((category) => queryPk<Listing>(`CATQUIZ#${category.id}`)));
  return { categories, rows: rows.flat(), countByCategory: new Map(categories.map((category, i) => [category.id, rows[i]!.length])) };
}

/** 問題数には削除済みのクイズを含めない（今のMySQL版は含めて数えている） */
export async function getCategoriesWithCount() {
  const { categories, countByCategory } = await getAllListings();
  return categories
    .map(({ id, slug, category_name, description, display_order }) => ({ id, slug, category_name, description, display_order, quiz_count: countByCategory.get(id) ?? 0 }))
    .sort((a, b) => (a.display_order ?? a.id) - (b.display_order ?? b.id) || a.id - b.id);
}

export async function getTagsWithCount() {
  const [tags, { rows }] = await Promise.all([getTags(), getAllListings()]);
  return tags
    .map(({ id, slug, name }) => ({ id, slug, name, quiz_count: rows.filter((row) => row.tagIds.includes(id)).length }))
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

export async function updateTag(id: number, input: { slug?: string; name?: string }): Promise<void> {
  await withRetry(async () => {
    const current = await getItem<Tag>(keys.tag(id));
    if (!current) throw new QuizError('tag_not_found');
    await transact(replaceSteps('tag', current, { id, slug: current.slug, ...defined({ slug: input.slug, name: input.name }) } as Tag));
  });
}

/**
 * タグの行と slug の予約だけを消す。クイズに残った番号は表示時に無視され、番号は再利用しない。
 * クイズを1問ずつ直さないので、付いている問題が何問あっても1回のトランザクションで終わる
 */
export async function deleteTag(id: number): Promise<{ detachedCount: number }> {
  const { rows } = await getAllListings();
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
