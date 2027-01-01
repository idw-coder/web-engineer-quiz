import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';

import { QUIZ_TABLE, batchWrite, createTables, db, onAws } from '../src/db.ts';
import { AGENT_AUTHOR_ID, type QuizItem, getCategories, getCategoryQuizzes, getQuiz, invalidateCounts, keys, toListing } from '../src/quiz.ts';
import { readAll, toIso } from './mysql.ts';

const source = readAll();
const quizzes: QuizItem[] = source.quizzes.map((row) => ({
  id: row.id, slug: row.slug, categoryId: row.category_id, authorId: row.author_id,
  question: row.question, explanation: row.explanation,
  choices: source.choices.filter((choice) => choice.quiz_id === row.id).map((choice) => ({
    id: choice.id, choice_text: choice.choice_text, is_correct: Boolean(choice.is_correct),
    ...(choice.display_order != null ? { display_order: choice.display_order } : {}),
  })),
  tagIds: source.taggings.filter((tagging) => tagging.quiz_id === row.id).map((tagging) => tagging.quiz_tag_id),
  createdAt: toIso(row.created_at), updatedAt: toIso(row.updated_at),
  ...(row.deleted_at ? { deletedAt: toIso(row.deleted_at) } : {}), version: 1,
}));

await createTables();
const items = [
  ...source.categories.map(({ deleted_at, ...category }) => ({ ...keys.category(category.id), ...category, ...(deleted_at ? { deletedAt: toIso(deleted_at) } : {}) })),
  ...source.categories.map(({ id, slug }) => ({ ...keys.categorySlug(slug), id })),
  ...source.tags.flatMap((tag) => [{ ...keys.tag(tag.id), ...tag }, { ...keys.tagSlug(tag.slug), id: tag.id }]),
  ...quizzes.flatMap((quiz) => [
    { ...keys.quiz(quiz.id), ...quiz },
    { ...keys.slug(quiz.slug), quizId: quiz.id },
    ...(quiz.deletedAt ? [] : [toListing(quiz)]),
  ]),
];
// slug の重複は小文字にして比べる。MySQL はアクセント記号の違いも同じとみなすので、英数字以外が混ざっていないことを確かめる
for (const { slug } of [...source.quizzes, ...source.categories, ...source.tags]) assert.match(slug, /^[\x21-\x7e]+$/);
// AWS では書き込みの量を毎秒15に固定している（infra/db）ので、超えて断られないよう、少し余裕を見て毎秒12の速さで書く
const WRITES_PER_SECOND = 12;
const writeUnits = (item: object) => Math.ceil(Buffer.byteLength(JSON.stringify(item)) / 1024);
if (onAws) console.log(`書き込み ${items.length} 件、約 ${Math.ceil(items.reduce((sum, item) => sum + writeUnits(item), 0) / WRITES_PER_SECOND)} 秒`);
for (let i = 0; i < items.length; i += 10) {
  const chunk = items.slice(i, i + 10);
  const started = Date.now();
  await batchWrite(QUIZ_TABLE, chunk.map((Item) => ({ PutRequest: { Item } })));
  const wait = chunk.reduce((sum, item) => sum + writeUnits(item), 0) / WRITES_PER_SECOND * 1000 - (Date.now() - started);
  if (onAws && wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
}
// 移行した直後も1日の上限が正しく効くよう、直近24時間の登録を引き継ぐ
const recent = quizzes.filter((quiz) => quiz.authorId === AGENT_AUTHOR_ID && Date.parse(quiz.createdAt) >= Date.now() - 24 * 60 * 60 * 1000).map(({ id, createdAt }) => ({ id, at: createdAt }));
await db.send(new PutCommand({ TableName: QUIZ_TABLE, Item: { ...keys.agentState, version: 1, recent } }));
const maxId = Math.max(...quizzes.map((quiz) => quiz.id));
for (const [sk, value] of [['QUIZ', maxId], ['CATEGORY', Math.max(...source.categories.map(({ id }) => id))], ['TAG', Math.max(...source.tags.map(({ id }) => id))]] as const) {
  await db.send(new PutCommand({ TableName: QUIZ_TABLE, Item: { pk: 'COUNTER', sk, value } }));
}
await invalidateCounts();

// MySQL から組み立てた期待値と、DynamoDB から読んだ結果を全問で比べる
const tagsOf = (quiz: QuizItem) => source.tags.filter((tag) => quiz.tagIds.includes(tag.id)).sort((a, b) => (a.slug < b.slug ? -1 : 1));
const live = quizzes.filter((quiz) => !quiz.deletedAt);
for (const quiz of live) {
  assert.deepEqual(await getQuiz(quiz.id), {
    id: quiz.id, slug: quiz.slug, category_id: quiz.categoryId, question: quiz.question,
    ...(quiz.explanation != null ? { explanation: quiz.explanation } : {}), choices: quiz.choices, tags: tagsOf(quiz),
  });
}
const categories = await getCategories();
for (const category of categories) {
  assert.deepEqual(
    (await getCategoryQuizzes(category.id)).map(({ id, tags }) => ({ id, tags })),
    live.filter((quiz) => quiz.categoryId === category.id).map((quiz) => ({ id: quiz.id, tags: tagsOf(quiz) })),
  );
}
console.log(`一致: クイズ ${live.length} 問、カテゴリー ${categories.length} 件。最大ID ${maxId}`);

const capacity = async (pk: string) => {
  const page = await db.send(new QueryCommand({ TableName: QUIZ_TABLE, KeyConditionExpression: 'pk = :pk', ExpressionAttributeValues: { ':pk': pk }, ConsistentRead: true, ReturnConsumedCapacity: 'TOTAL' }));
  return { units: page.ConsumedCapacity?.CapacityUnits, count: page.Count, more: Boolean(page.LastEvaluatedKey) };
};
const biggest = categories.map((category) => ({ id: category.id, slug: category.slug, count: live.filter((quiz) => quiz.categoryId === category.id).length })).sort((a, b) => b.count - a.count)[0]!;
console.log('読み取り量 一番多いカテゴリー', biggest.slug, await capacity(`CATQUIZ#${biggest.id}`), 'タグ', await capacity('TAG'));

// 検索用JSON
const full = live.map((quiz) => ({ id: quiz.id, c: quiz.categoryId, q: quiz.question, t: tagsOf(quiz).map((tag) => tag.slug), e: quiz.explanation ?? '' }));
const light = full.map(({ e: _, ...rest }) => rest);
mkdirSync('data', { recursive: true });
for (const [name, data] of Object.entries({ 'search-light': light, 'search-full': full })) {
  const json = JSON.stringify(data);
  writeFileSync(`data/${name}.json`, json);
  console.log(`${name}.json ${(Buffer.byteLength(json) / 1024).toFixed(0)}KB gzip ${(gzipSync(json).length / 1024).toFixed(0)}KB`);
}
