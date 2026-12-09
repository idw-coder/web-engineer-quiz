export interface RandomQuizSession {
  quizzes: { id: number; categorySlug: string; question: string }[];
  currentIndex: number;
  answers: { quizId: number; isCorrect: boolean }[];
  settings: {
    categoryId: number | "all";
    count: number;
  };
  /** 省略時は 'random'（復習モードは完了時の遷移先と進捗ラベルが変わる） */
  mode?: "random" | "review";
  /** 演習を終えた日時。前回の演習（lastPractice）として保存するときに付ける */
  finishedAt?: string;
  /**
   * カテゴリートップの演習画面から始めたセッションは 'practice'。状態・分野・ブックマークで絞った出題なので、
   * 結果画面の「同じ設定でもう一度」（カテゴリーと出題数だけで抽選し直す）は出さず、演習画面へ戻す
   */
  source?: "practice";
}

const SESSION_KEY = "random_quiz_session";

export function getRandomSession(): RandomQuizSession | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = sessionStorage.getItem(SESSION_KEY);
    if (!stored) return null;
    return JSON.parse(stored);
  } catch {
    return null;
  }
}

export function saveRandomSession(session: RandomQuizSession): void {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearRandomSession(): void {
  if (typeof window === "undefined") return;
  sessionStorage.removeItem(SESSION_KEY);
}
