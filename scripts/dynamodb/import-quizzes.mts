import assert from 'node:assert/strict';

import { QUIZ_TABLE, createTables, onAws } from '@/lib/server/db';
import { AGENT_AUTHOR_ID, type QuizItem, getCategories, getCategoryQuizzes, getQuiz, keys, toListing } from '@/lib/server/quiz';
import { readAll, toIso } from './mysql.mts';
import { type Item, parseMode, run, syncTable } from './sync.mts';

const DAY_MS = 24 * 60 * 60 * 1000;
const maxId = (rows: { id: number }[]) => Math.max(0, ...rows.map(({ id }) => id));

run(async () => {
  const { final } = parseMode();
  await createTables();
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
  // slug の重複は小文字にして比べる。MySQL はアクセント記号の違いも同じとみなすので、英数字以外が混ざっていないことを確かめる
  for (const { slug } of [...source.quizzes, ...source.categories, ...source.tags]) assert.match(slug, /^[\x21-\x7e]+$/);
  // 移行した直後も1日の上限が正しく効くよう、直近24時間の登録を引き継ぐ
  const recent = quizzes.filter((quiz) => quiz.authorId === AGENT_AUTHOR_ID && Date.parse(quiz.createdAt) >= Date.now() - DAY_MS).map(({ id, createdAt }) => ({ id, at: createdAt }));

  const items: Item[] = [
    ...source.categories.map(({ deleted_at, ...category }) => ({ ...keys.category(category.id), ...category, ...(deleted_at ? { deletedAt: toIso(deleted_at) } : {}) })),
    ...source.categories.map(({ id, slug }) => ({ ...keys.categorySlug(slug), id })),
    ...source.tags.flatMap((tag) => [{ ...keys.tag(tag.id), ...tag }, { ...keys.tagSlug(tag.slug), id: tag.id }]),
    ...quizzes.flatMap((quiz) => [
      { ...keys.quiz(quiz.id), ...quiz },
      { ...keys.slug(quiz.slug), quizId: quiz.id },
      ...(quiz.deletedAt ? [] : [toListing(quiz)]),
    ]),
    { ...keys.agentState, version: 1, recent },
  ];
  const counters = [['QUIZ', maxId(quizzes)], ['CATEGORY', maxId(source.categories)], ['TAG', maxId(source.tags)]].map(([sk, value]) => ({ pk: 'COUNTER', sk: String(sk), value }));
  // 固定した書き込みの量（infra）は毎秒15
  await syncTable(QUIZ_TABLE, items, counters, { final, unitsPerSecond: 12 });

  const live = quizzes.filter((quiz) => !quiz.deletedAt);
  console.log(`クイズ ${live.length} 問、カテゴリー ${source.categories.filter((category) => !category.deleted_at).length} 件`);
  if (onAws) return;

  // 手元では、アプリの読み取り関数で読んだ結果も全問で比べる
  const tagsOf = (quiz: QuizItem) => source.tags.filter((tag) => quiz.tagIds.includes(tag.id)).sort((a, b) => (a.slug < b.slug ? -1 : 1));
  for (const quiz of live) {
    assert.deepEqual(await getQuiz(quiz.id), {
      id: quiz.id, slug: quiz.slug, category_id: quiz.categoryId, question: quiz.question,
      ...(quiz.explanation != null ? { explanation: quiz.explanation } : {}), choices: quiz.choices, tags: tagsOf(quiz),
    });
  }
  for (const category of await getCategories()) {
    assert.deepEqual(
      (await getCategoryQuizzes(category.id)).map(({ id, tags }) => ({ id, tags })),
      live.filter((quiz) => quiz.categoryId === category.id).map((quiz) => ({ id: quiz.id, tags: tagsOf(quiz) })),
    );
  }
});
