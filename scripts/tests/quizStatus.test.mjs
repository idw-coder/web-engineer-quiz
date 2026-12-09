import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildQuizStatusMap, getQuizStatus } from '../../src/lib/quizStatus.ts';

const a = (quizId, isCorrect, minute) => ({
  quizId,
  categoryId: 1,
  isCorrect,
  answeredAt: `2026-12-09T10:${String(minute).padStart(2, '0')}:00.000Z`,
});

test('履歴がない問題は未回答', () => {
  assert.equal(getQuizStatus(buildQuizStatusMap([]), 1), 'unanswered');
});

test('最後が不正解なら、それまで何回正解していても不正解', () => {
  const map = buildQuizStatusMap([a(1, true, 1), a(1, true, 2), a(1, false, 3)]);
  assert.equal(getQuizStatus(map, 1), 'incorrect');
});

test('正解→不正解→正解は1回正解', () => {
  const map = buildQuizStatusMap([a(1, true, 1), a(1, false, 2), a(1, true, 3)]);
  assert.equal(getQuizStatus(map, 1), 'correctOnce');
});

test('連続正解2回以上は2連正解', () => {
  const map = buildQuizStatusMap([a(1, false, 1), a(1, true, 2), a(1, true, 3), a(1, true, 4)]);
  assert.equal(getQuizStatus(map, 1), 'correctStreak');
});

test('問題ごとに別々に数える', () => {
  const map = buildQuizStatusMap([a(1, true, 1), a(2, true, 2), a(1, true, 3)]);
  assert.equal(getQuizStatus(map, 1), 'correctStreak');
  assert.equal(getQuizStatus(map, 2), 'correctOnce');
});
