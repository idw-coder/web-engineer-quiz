import type { QuizAnswer } from './quizHistoryMerge';

/** 解答履歴から決まる問題の状態。表示名は QUIZ_STATUS_LABELS */
export type QuizStatus = 'unanswered' | 'incorrect' | 'correctOnce' | 'correctStreak';

export const QUIZ_STATUS_ORDER: QuizStatus[] = [
  'unanswered',
  'incorrect',
  'correctOnce',
  'correctStreak',
];

export const QUIZ_STATUS_LABELS: Record<QuizStatus, string> = {
  unanswered: '未回答',
  incorrect: '不正解',
  correctOnce: '1回正解',
  correctStreak: '2連正解',
};

/** チェックボックスの近くに常に出す判定条件の説明 */
export const QUIZ_STATUS_DESCRIPTION =
  '不正解は直近の解答が不正解。1回正解は現在の連続正解が1回、2連正解は2回以上';

/**
 * 問題ごとの状態を返す。answers は古い順に並んでいる前提（useQuizHistory の answers がそう）。
 * 連続正解は最新の解答からさかのぼって数える。「正解→不正解→正解」は 1回正解。
 */
export function buildQuizStatusMap(answers: QuizAnswer[]): Map<number, QuizStatus> {
  const streakByQuiz = new Map<number, number>();
  for (const answer of answers) {
    const current = streakByQuiz.get(answer.quizId) ?? 0;
    streakByQuiz.set(answer.quizId, answer.isCorrect ? current + 1 : 0);
  }

  const statusByQuiz = new Map<number, QuizStatus>();
  for (const [quizId, streak] of streakByQuiz) {
    statusByQuiz.set(
      quizId,
      streak === 0 ? 'incorrect' : streak === 1 ? 'correctOnce' : 'correctStreak',
    );
  }
  return statusByQuiz;
}

export function getQuizStatus(statusByQuiz: Map<number, QuizStatus>, quizId: number): QuizStatus {
  return statusByQuiz.get(quizId) ?? 'unanswered';
}
