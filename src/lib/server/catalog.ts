import { QUIZ_TABLE, type TransactStep, allocateIds, transact } from './db';
import { getListings } from './listings';
import {
  type Category, NOT_EXISTS, QuizError, type Tag,
  del, getCategories, getItem, getTags, keys, put, withRetry,
} from './quiz';

/** 削除していないカテゴリーと、その問題一覧の行 */
export async function getCategoriesWithListings() {
  return Promise.all((await getCategories()).map(async (category) => ({ category, rows: await getListings(category.id) })));
}

export async function getCategoriesWithCount() {
  return (await getCategoriesWithListings())
    .map(({ category: { id, slug, category_name, description, display_order }, rows }) => ({ id, slug, category_name, description, display_order, quiz_count: rows.length }))
    .sort((a, b) => (a.display_order ?? a.id) - (b.display_order ?? b.id) || a.id - b.id);
}

export async function getTagsWithCount() {
  const [tags, categories] = await Promise.all([getTags(), getCategoriesWithListings()]);
  const counts = new Map<number, number>();
  for (const tagId of categories.flatMap(({ rows }) => rows.flatMap((row) => row.tagIds))) counts.set(tagId, (counts.get(tagId) ?? 0) + 1);
  return tags
    .map(({ id, slug, name }) => ({ id, slug, name, quiz_count: counts.get(id) ?? 0 }))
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
  const rows = (await getCategoriesWithListings()).flatMap((category) => category.rows);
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
