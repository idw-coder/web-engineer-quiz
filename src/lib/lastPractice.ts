import type { RandomQuizSession } from './randomQuizSession';

/**
 * カテゴリーごとの「前回の演習」を localStorage に1件ずつ残す。
 * 演習中のセッションは sessionStorage にあり、結果を表示すると消えるため、翌日以降に出すには別に保存する必要がある。
 * 端末をまたいでは引き継がない（DBには保存しない）。
 */
const KEY_PREFIX = 'last_practice:';

export function saveLastPractice(session: RandomQuizSession): void {
  if (typeof window === 'undefined') return;
  const { categoryId } = session.settings;
  // 全カテゴリーから出題した演習と、復習ページの演習はカテゴリートップに出す先がない
  if (categoryId === 'all' || session.mode === 'review') return;
  if (session.answers.length === 0) return;

  const saved: RandomQuizSession = {
    ...session,
    // 「前回の結果を見る」で結果画面を開き直したときに日時が上書きされないよう、付いていればそのまま使う
    finishedAt: session.finishedAt ?? new Date().toISOString(),
  };
  try {
    localStorage.setItem(`${KEY_PREFIX}${categoryId}`, JSON.stringify(saved));
  } catch {
    // 容量超過などで保存できなくても演習そのものには影響しない
  }
}

export function getLastPractice(categoryId: number): RandomQuizSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = localStorage.getItem(`${KEY_PREFIX}${categoryId}`);
    if (!stored) return null;
    const parsed = JSON.parse(stored) as RandomQuizSession;
    if (!Array.isArray(parsed.quizzes) || !Array.isArray(parsed.answers)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** すべてのカテゴリーの前回の演習を消す。ログアウト時に呼び、次に同じブラウザを使う人に結果を見せない */
export function clearAllLastPractice(): void {
  if (typeof window === 'undefined') return;
  Object.keys(localStorage)
    .filter((key) => key.startsWith(KEY_PREFIX))
    .forEach((key) => localStorage.removeItem(key));
}
