// 実行: pnpm test（node --test scripts/tests/*.test.mjs）
// DBには接続しない。DBを使う部分は、切り出した判定関数だけを確かめる
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AGENT_CREATE_ALLOWED_CATEGORIES,
  AGENT_QUIZ_DAILY_LIMIT,
  findDuplicateQuestions,
  findUnknownTagErrors,
  isAgentCreateCategoryAllowed,
  isQuizSlugDuplicateError,
  judgeDailyLimit,
  judgeSlugConflicts,
  normalizeQuestionText,
  validateAgentQuizCreateBody,
} from '../../src/lib/server/agentQuizCreateRules.ts';

const quiz = (overrides = {}) => ({
  slug: 'aws-asg-target-tracking',
  question: 'ターゲット追跡スケーリングポリシーの説明として正しいものはどれか。',
  choices: [
    { text: '選択肢A', is_correct: false },
    { text: '選択肢B', is_correct: true },
  ],
  explanation: '解説',
  tags: ['ec2'],
  ...overrides,
});

const body = (quizzes = [quiz()], overrides = {}) => ({ category: 'aws-basic', quizzes, ...overrides });

const without = (object, key) => Object.fromEntries(Object.entries(object).filter(([k]) => k !== key));

const validate = (value) => validateAgentQuizCreateBody(value);

/** エラーの field だけを [quiz_index, field] の組で返す */
const fields = (result) => {
  assert.equal(result.ok, false, '検証に失敗するはず');
  return result.errors.map((error) => [error.quiz_index, error.field]);
};

test('検証: 正しい本文は受け取ったままの値を返す', () => {
  const result = validate(body([quiz({ question: '  前後の空白も残す  ' })]));
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, {
    category: 'aws-basic',
    quizzes: [quiz({ question: '  前後の空白も残す  ' })],
  });
});

test('検証: tags は省略でき、空配列になる', () => {
  const result = validate(body([without(quiz(), 'tags')]));
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.quizzes[0].tags, []);
});

test('検証: 本文がオブジェクトでなければエラー', () => {
  for (const value of [null, [], 'x', 1]) {
    assert.equal(validate(value).ok, false, JSON.stringify(value));
  }
});

test('検証: 未知のプロパティはどの階層でもエラー', () => {
  assert.deepEqual(fields(validate(body([quiz()], { categry: 'x' }))), [[null, 'categry']]);
  assert.deepEqual(fields(validate(body([quiz({ explanaton: 'x' })]))), [[0, 'explanaton']]);
  assert.deepEqual(
    fields(validate(body([quiz({ choices: [{ text: 'A', is_correct: false, order: 1 }, { text: 'B', is_correct: true }] })]))),
    [[0, 'choices[0].order']],
  );
  // 送信時に取り除くはずの sources が残っていてもエラー
  assert.deepEqual(fields(validate(body([quiz({ sources: [] })]))), [[0, 'sources']]);
});

test('検証: category と quizzes は必須', () => {
  assert.deepEqual(fields(validate({ quizzes: [quiz()] })), [[null, 'category']]);
  assert.deepEqual(fields(validate({ category: 'aws-basic' })), [[null, 'quizzes']]);
  assert.deepEqual(fields(validate(body([quiz()], { category: '' }))), [[null, 'category']]);
  assert.deepEqual(fields(validate(body([quiz()], { category: 1 }))), [[null, 'category']]);
});

test('検証: quizzes は1〜50件', () => {
  assert.deepEqual(fields(validate(body([]))), [[null, 'quizzes']]);
  const many = (n) =>
    Array.from({ length: n }, (_, i) => quiz({ slug: `aws-q-${i}`, question: `問題${i}` }));
  assert.equal(validate(body(many(50))).ok, true);
  assert.deepEqual(fields(validate(body(many(51)))), [[null, 'quizzes']]);
  assert.deepEqual(fields(validate(body('not array'))), [[null, 'quizzes']]);
});

test('検証: 問題がオブジェクトでなければエラー', () => {
  assert.deepEqual(fields(validate(body([quiz(), 'x']))), [[1, '']]);
});

test('検証: 必須項目がなければエラー', () => {
  for (const key of ['slug', 'question', 'choices', 'explanation']) {
    assert.deepEqual(fields(validate(body([without(quiz(), key)]))), [[0, key]], key);
  }
});

test('検証: slug の形式と長さ', () => {
  for (const slug of ['a', 'aws-s3', 'a1-b2-c3', 'x'.repeat(100)]) {
    assert.equal(validate(body([quiz({ slug })])).ok, true, slug);
  }
  for (const slug of ['', 'AWS-S3', 'aws_s3', 'aws--s3', '-aws', 'aws-', 'aws s3', 'あ', 'x'.repeat(101), 1, null]) {
    assert.deepEqual(fields(validate(body([quiz({ slug })]))), [[0, 'slug']], String(slug));
  }
});

test('検証: 空白だけの文字列はエラー（全角スペース・改行も空白）', () => {
  for (const value of ['', ' ', '\n\t', '\u3000']) {
    assert.deepEqual(fields(validate(body([quiz({ question: value })]))), [[0, 'question']], JSON.stringify(value));
    assert.deepEqual(fields(validate(body([quiz({ explanation: value })]))), [[0, 'explanation']], JSON.stringify(value));
    assert.deepEqual(
      fields(validate(body([quiz({ choices: [{ text: value, is_correct: false }, { text: 'B', is_correct: true }] })]))),
      [[0, 'choices[0].text']],
      JSON.stringify(value),
    );
  }
});

test('検証: 文字列でなければ変換せずにエラー', () => {
  assert.deepEqual(fields(validate(body([quiz({ question: 123 })]))), [[0, 'question']]);
  assert.deepEqual(fields(validate(body([quiz({ explanation: null })]))), [[0, 'explanation']]);
  assert.deepEqual(fields(validate(body([quiz({ explanation: { type: 'doc' } })]))), [[0, 'explanation']]);
});

test('検証: 文字数の上限（サロゲートペアは1文字）', () => {
  assert.equal(validate(body([quiz({ question: 'あ'.repeat(2000) })])).ok, true);
  assert.equal(validate(body([quiz({ question: '😀'.repeat(2000) })])).ok, true);
  assert.deepEqual(fields(validate(body([quiz({ question: 'あ'.repeat(2001) })]))), [[0, 'question']]);
  assert.equal(validate(body([quiz({ explanation: 'x'.repeat(10000) })])).ok, true);
  assert.deepEqual(fields(validate(body([quiz({ explanation: 'x'.repeat(10001) })]))), [[0, 'explanation']]);
  const choices = (text) => [{ text, is_correct: false }, { text: 'B', is_correct: true }];
  assert.equal(validate(body([quiz({ choices: choices('x'.repeat(500)) })])).ok, true);
  assert.deepEqual(fields(validate(body([quiz({ choices: choices('x'.repeat(501)) })]))), [[0, 'choices[0].text']]);
});

test('検証: 選択肢は2〜6個', () => {
  const choices = (n) =>
    Array.from({ length: n }, (_, i) => ({ text: `選択肢${i}`, is_correct: i === 0 }));
  assert.equal(validate(body([quiz({ choices: choices(2) })])).ok, true);
  assert.equal(validate(body([quiz({ choices: choices(6) })])).ok, true);
  assert.deepEqual(fields(validate(body([quiz({ choices: choices(1) })]))), [[0, 'choices']]);
  assert.deepEqual(fields(validate(body([quiz({ choices: choices(7) })]))), [[0, 'choices']]);
  assert.deepEqual(fields(validate(body([quiz({ choices: 'A,B' })]))), [[0, 'choices']]);
});

test('検証: is_correct は boolean だけ。文字列 "false" を正解として扱わない', () => {
  for (const value of ['false', 'true', 0, 1, null]) {
    const result = validate(
      body([quiz({ choices: [{ text: 'A', is_correct: value }, { text: 'B', is_correct: true }] })]),
    );
    assert.deepEqual(fields(result), [[0, 'choices[0].is_correct']], JSON.stringify(value));
  }
  assert.deepEqual(
    fields(validate(body([quiz({ choices: [{ text: 'A' }, { text: 'B', is_correct: true }] })]))),
    [[0, 'choices[0].is_correct']],
  );
});

test('検証: 正解はちょうど1つ', () => {
  const none = [{ text: 'A', is_correct: false }, { text: 'B', is_correct: false }];
  const two = [{ text: 'A', is_correct: true }, { text: 'B', is_correct: true }];
  const noneResult = validate(body([quiz({ choices: none })]));
  assert.deepEqual(fields(noneResult), [[0, 'choices']]);
  assert.match(noneResult.errors[0].message, /found 0/);
  const twoResult = validate(body([quiz({ choices: two })]));
  assert.deepEqual(fields(twoResult), [[0, 'choices']]);
  assert.match(twoResult.errors[0].message, /found 2/);
});

test('検証: 同じ問題内の選択肢の重複は前後の空白を除いて比べる', () => {
  const choices = [
    { text: '選択肢A', is_correct: false },
    { text: ' 選択肢A\n', is_correct: true },
  ];
  assert.deepEqual(fields(validate(body([quiz({ choices })]))), [[0, 'choices[1].text']]);
  // 別の問題なら同じ選択肢があってよい
  assert.equal(validate(body([quiz(), quiz({ slug: 'aws-other', question: '別の問題' })])).ok, true);
});

test('検証: タグは0〜10個、slug の形式、重複不可', () => {
  assert.equal(validate(body([quiz({ tags: [] })])).ok, true);
  const tags = (n) => Array.from({ length: n }, (_, i) => `tag-${i}`);
  assert.equal(validate(body([quiz({ tags: tags(10) })])).ok, true);
  assert.deepEqual(fields(validate(body([quiz({ tags: tags(11) })]))), [[0, 'tags']]);
  assert.deepEqual(fields(validate(body([quiz({ tags: ['ec2', 'ec2'] })]))), [[0, 'tags[1]']]);
  assert.deepEqual(fields(validate(body([quiz({ tags: ['EC2'] })]))), [[0, 'tags[0]']]);
  assert.deepEqual(fields(validate(body([quiz({ tags: [1] })]))), [[0, 'tags[0]']]);
  assert.deepEqual(fields(validate(body([quiz({ tags: 'ec2' })]))), [[0, 'tags']]);
});

test('検証: リクエスト内の slug の重複', () => {
  const result = validate(body([quiz(), quiz({ question: '別の問題' })]));
  assert.deepEqual(fields(result), [[1, 'slug']]);
  assert.match(result.errors[0].message, /quizzes\[0\]/);
});

test('検証: リクエスト内の問題文の重複は正規化して比べる', () => {
  const result = validate(
    body([
      quiz({ question: 'S3 の\nストレージクラスは？' }),
      quiz({ slug: 'aws-other', question: '  S3  の ストレージクラスは？ ' }),
    ]),
  );
  assert.deepEqual(fields(result), [[1, 'question']]);
});

test('検証: エラーにはどの問題か分かる slug が付く', () => {
  const result = validate(body([quiz(), quiz({ slug: 'aws-second', question: '別', explanation: ' ' })]));
  assert.deepEqual(result.errors, [
    { quiz_index: 1, slug: 'aws-second', field: 'explanation', message: 'must not be empty or whitespace only' },
  ]);
});

test('正規化: 前後の空白を除き、連続する空白・改行を半角スペース1つにする', () => {
  assert.equal(normalizeQuestionText('  a  b\n\nc\t d  '), 'a b c d');
  assert.equal(normalizeQuestionText('全角\u3000\u3000スペース'), '全角 スペース');
  assert.equal(normalizeQuestionText('a\r\nb'), 'a b');
  assert.equal(normalizeQuestionText('大文字A'), '大文字A');
});

test('許可カテゴリー: aws-basic だけ', () => {
  assert.deepEqual(AGENT_CREATE_ALLOWED_CATEGORIES, ['aws-basic']);
  assert.equal(isAgentCreateCategoryAllowed('aws-basic'), true);
  assert.equal(isAgentCreateCategoryAllowed('AWS-BASIC'), false);
  assert.equal(isAgentCreateCategoryAllowed('docker'), false);
});

test('タグの存在: DBにないタグを、問題とタグの位置付きで返す', () => {
  const quizzes = [quiz({ tags: ['ec2', 'nope'] }), quiz({ slug: 'aws-b', tags: ['S3'.toLowerCase()] })];
  assert.deepEqual(findUnknownTagErrors(quizzes, ['ec2', 'S3']), [
    { quiz_index: 0, slug: 'aws-asg-target-tracking', field: 'tags[1]', message: 'tag does not exist: nope' },
  ]);
  assert.deepEqual(findUnknownTagErrors([quiz({ tags: [] })], []), []);
});

const CATEGORY_ID = 3;

/** quiz() と同じ内容で保存されている既存の行 */
const existing = (overrides = {}) => ({
  id: 101,
  slug: 'aws-asg-target-tracking',
  category_id: CATEGORY_ID,
  question: quiz().question,
  explanation: '解説',
  deleted: false,
  choices: [
    { choice_text: '選択肢A', is_correct: false },
    { choice_text: '選択肢B', is_correct: true },
  ],
  tags: ['ec2'],
  ...overrides,
});

test('対策A: 1問も衝突しなければ none', () => {
  assert.deepEqual(judgeSlugConflicts([quiz()], CATEGORY_ID, []), { kind: 'none' });
});

test('対策A: 全問が既存と一致すれば already_created で既存のIDを返す', () => {
  const quizzes = [quiz(), quiz({ slug: 'aws-b', question: '問題B', tags: ['s3', 'ec2'] })];
  const rows = [
    existing(),
    existing({ id: 102, slug: 'aws-b', question: '問題B', tags: ['ec2', 's3'] }),
  ];
  assert.deepEqual(judgeSlugConflicts(quizzes, CATEGORY_ID, rows), {
    kind: 'already_created',
    quizzes: [
      { slug: 'aws-asg-target-tracking', id: 101 },
      { slug: 'aws-b', id: 102 },
    ],
  });
});

test('対策A: 内容が1か所でも違えば different で 409', () => {
  const cases = [
    existing({ category_id: 4 }),
    existing({ question: `${quiz().question} ` }),
    existing({ explanation: '別の解説' }),
    existing({ explanation: null }),
    existing({ choices: [{ choice_text: '選択肢B', is_correct: true }, { choice_text: '選択肢A', is_correct: false }] }),
    existing({ choices: [{ choice_text: '選択肢A', is_correct: true }, { choice_text: '選択肢B', is_correct: false }] }),
    existing({ choices: [{ choice_text: '選択肢A', is_correct: false }] }),
    existing({ tags: [] }),
    existing({ tags: ['ec2', 's3'] }),
  ];
  for (const row of cases) {
    assert.deepEqual(
      judgeSlugConflicts([quiz()], CATEGORY_ID, [row]),
      { kind: 'conflict', conflicts: [{ slug: 'aws-asg-target-tracking', state: 'different', id: 101 }] },
      JSON.stringify(row),
    );
  }
});

test('対策A: 削除済みの行は内容が同じでも deleted で 409', () => {
  assert.deepEqual(judgeSlugConflicts([quiz()], CATEGORY_ID, [existing({ deleted: true })]), {
    kind: 'conflict',
    conflicts: [{ slug: 'aws-asg-target-tracking', state: 'deleted', id: 101 }],
  });
});

test('対策A: 一部だけ既存にあれば、一致していても 409 で衝突した問題だけを返す', () => {
  const quizzes = [quiz(), quiz({ slug: 'aws-new', question: '新しい問題' })];
  assert.deepEqual(judgeSlugConflicts(quizzes, CATEGORY_ID, [existing()]), {
    kind: 'conflict',
    conflicts: [{ slug: 'aws-asg-target-tracking', state: 'same', id: 101 }],
  });
});

test('対策A: same・different・deleted が混ざれば全部を状態付きで返す', () => {
  const quizzes = [
    quiz(),
    quiz({ slug: 'aws-b', question: '問題B' }),
    quiz({ slug: 'aws-c', question: '問題C' }),
  ];
  const rows = [
    existing(),
    existing({ id: 102, slug: 'aws-b', question: '別の問題文' }),
    existing({ id: 103, slug: 'aws-c', question: '問題C', deleted: true }),
  ];
  assert.deepEqual(judgeSlugConflicts(quizzes, CATEGORY_ID, rows), {
    kind: 'conflict',
    conflicts: [
      { slug: 'aws-asg-target-tracking', state: 'same', id: 101 },
      { slug: 'aws-b', state: 'different', id: 102 },
      { slug: 'aws-c', state: 'deleted', id: 103 },
    ],
  });
});

test('対策A: 既存の slug が大文字でも衝突として扱う（照合順序が大文字と小文字を区別しない）', () => {
  assert.deepEqual(judgeSlugConflicts([quiz()], CATEGORY_ID, [existing({ slug: 'AWS-ASG-Target-Tracking' })]), {
    kind: 'already_created',
    quizzes: [{ slug: 'aws-asg-target-tracking', id: 101 }],
  });
});

test('問題文の重複: 正規化して既存と比べ、既存のIDを返す', () => {
  const quizzes = [
    quiz({ question: 'S3 の  ストレージ\nクラスは？' }),
    quiz({ slug: 'aws-new', question: '新しい問題' }),
  ];
  const rows = [
    { id: 7, question: '  S3 の ストレージ クラスは？' },
    { id: 8, question: '関係ない問題' },
  ];
  assert.deepEqual(findDuplicateQuestions(quizzes, rows), [{ slug: 'aws-asg-target-tracking', id: 7 }]);
  assert.deepEqual(findDuplicateQuestions([quiz({ question: 'S3 のストレージクラスは？' })], rows), []);
});

test('1日の上限: 100問', () => {
  assert.equal(AGENT_QUIZ_DAILY_LIMIT, 100);
});

test('1日の上限: 直近24時間の件数 + 今回の件数が上限以下なら登録できる', () => {
  assert.deepEqual(judgeDailyLimit(0, 1), { allowed: true });
  assert.deepEqual(judgeDailyLimit(0, 50), { allowed: true });
  assert.deepEqual(judgeDailyLimit(50, 50), { allowed: true });
  assert.deepEqual(judgeDailyLimit(99, 1), { allowed: true });
});

test('1日の上限: 超えるなら上限・使用数・今回の件数を返す', () => {
  assert.deepEqual(judgeDailyLimit(100, 1), { allowed: false, limit: 100, used: 100, requested: 1 });
  assert.deepEqual(judgeDailyLimit(51, 50), { allowed: false, limit: 100, used: 51, requested: 50 });
  // 手で登録した問題などで、使用数がすでに上限を超えている場合
  assert.deepEqual(judgeDailyLimit(130, 1), { allowed: false, limit: 100, used: 130, requested: 1 });
});

test('1日の上限: 上限は引数で変えられる', () => {
  assert.deepEqual(judgeDailyLimit(3, 2, 5), { allowed: true });
  assert.deepEqual(judgeDailyLimit(3, 3, 5), { allowed: false, limit: 5, used: 3, requested: 3 });
});

test('1062: quiz.slug の一意キーだけを slug の衝突と判定する', () => {
  const dup = (sqlMessage) => ({ code: 'ER_DUP_ENTRY', errno: 1062, sqlMessage, message: sqlMessage });

  // MySQL 8 の形式と、5.7 以前の形式
  assert.equal(isQuizSlugDuplicateError(dup("Duplicate entry 'aws-x' for key 'quiz.IDX_80e0595aa5572aca26e681ee1e'")), true);
  assert.equal(isQuizSlugDuplicateError(dup("Duplicate entry 'aws-x' for key 'IDX_80e0595aa5572aca26e681ee1e'")), true);

  // タグの重複（quiz_tagging）や別のテーブルの一意キーは対象外
  assert.equal(isQuizSlugDuplicateError(dup("Duplicate entry '5-3' for key 'quiz_tagging.IDX_3ed9e5fe091dd9027336d9ce00'")), false);
  assert.equal(isQuizSlugDuplicateError(dup("Duplicate entry 'aws' for key 'quiz_category.IDX_b130831eb4f86dea4f85445a4a'")), false);
  assert.equal(isQuizSlugDuplicateError(dup("Duplicate entry 'x' for key 'other.IDX_80e0595aa5572aca26e681ee1e'")), false);

  // 1062 以外
  assert.equal(
    isQuizSlugDuplicateError({ code: 'ER_LOCK_WAIT_TIMEOUT', errno: 1205, sqlMessage: "for key 'quiz.IDX_80e0595aa5572aca26e681ee1e'" }),
    false,
  );
  assert.equal(isQuizSlugDuplicateError(new Error('boom')), false);
  assert.equal(isQuizSlugDuplicateError(null), false);
});
