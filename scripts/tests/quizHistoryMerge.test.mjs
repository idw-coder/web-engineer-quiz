// 実行: pnpm test（node --test scripts/tests/*.test.mjs）
// Node 24 の型除去で .ts を直接読み込む。tsc の対象外にするため .mjs で書いている
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeQuizHistory } from '../../src/lib/quizHistoryMerge.ts';

const a = (quizId, isCorrect, answeredAt) => ({ quizId, categoryId: 1, isCorrect, answeredAt });

test('DBで秒未満が丸められた同じ解答は1件にまとめる', () => {
  const server = [a(1, true, '2026-12-09T10:00:13.000Z')];
  const local = [a(1, true, '2026-12-09T10:00:12.600Z')];
  assert.equal(mergeQuizHistory(server, local).length, 1);
});

test('localStorageにしかない解答は残し、古い順に並べる', () => {
  const server = [a(1, false, '2026-12-09T10:00:05.000Z'), a(2, true, '2026-12-09T09:00:00.000Z')];
  const local = [a(1, true, '2026-12-09T11:00:00.000Z')];
  const merged = mergeQuizHistory(server, local);
  assert.deepEqual(
    merged.map((x) => x.answeredAt),
    ['2026-12-09T09:00:00.000Z', '2026-12-09T10:00:05.000Z', '2026-12-09T11:00:00.000Z'],
  );
});

test('時刻が近くても正誤が違えば別の解答として扱う', () => {
  const server = [a(1, false, '2026-12-09T10:00:00.000Z')];
  const local = [a(1, true, '2026-12-09T10:00:00.400Z')];
  assert.equal(mergeQuizHistory(server, local).length, 2);
});

test('DBの1件は localStorage の1件とだけ対応させる', () => {
  const server = [a(1, true, '2026-12-09T10:00:00.000Z')];
  const local = [a(1, true, '2026-12-09T10:00:00.200Z'), a(1, true, '2026-12-09T10:00:00.700Z')];
  assert.equal(mergeQuizHistory(server, local).length, 2);
});
