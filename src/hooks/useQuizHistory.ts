"use client";

import { useState, useCallback, useEffect, useMemo } from "react";
import { fetchNextApiJson } from "@/lib/nextApiClient";
import { mergeQuizHistory, type QuizAnswer } from "@/lib/quizHistoryMerge";

export type { QuizAnswer };

interface QuizHistoryData {
  answers: QuizAnswer[];
}

const STORAGE_KEY = "quiz_history";

/**
 * localStorageから履歴を読み込み、QuizAnswer[]を返す
 */
function loadFromStorage(): QuizAnswer[] {
  if (typeof window === "undefined") return [];
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];
    const data: QuizHistoryData = JSON.parse(stored);
    return data.answers || [];
  } catch (error) {
    console.error("Failed to load quiz history:", error);
    return [];
  }
}

/**
 * localStorageに履歴を保存する
 */
function saveToStorage(answers: QuizAnswer[]): void {
  if (typeof window === "undefined") return;
  try {
    const data: QuizHistoryData = { answers };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (error) {
    console.error("Failed to save quiz history:", error);
  }
}

/**
 * このページを開いてから解いた解答。ログイン中の解答はDBに入ると localStorage から取り除くため、
 * 解いた直後に別の画面へ移ると、DBへの保存が終わる前に履歴を読みにいって解答が抜けることがある。
 * 画面遷移（クライアント側の遷移）ではこの変数が残るので、ここからも読んで埋める。再読み込みすると消える
 */
let answersInThisPage: QuizAnswer[] = [];

/** localStorage の履歴と、このページで解いた解答を合わせる。両方に入っている解答は1件にする */
function loadLocalAnswers(): QuizAnswer[] {
  const stored = loadFromStorage();
  const seen = new Set(stored.map((a) => `${a.quizId}:${a.answeredAt}`));
  return [...stored, ...answersInThisPage.filter((a) => !seen.has(`${a.quizId}:${a.answeredAt}`))];
}

/** localStorage の履歴に1件足す。state には DB に入った解答も含まれるので、state を丸ごと書き込まない */
function appendToStorage(answer: QuizAnswer): void {
  saveToStorage([...loadFromStorage(), answer]);
}

/** DBに入った解答を localStorage から取り除く */
function removeFromStorage(answer: QuizAnswer): void {
  saveToStorage(
    loadFromStorage().filter(
      (a) => !(a.quizId === answer.quizId && a.answeredAt === answer.answeredAt),
    ),
  );
}

/**
 * ブラウザに残っている解答履歴を消す。ログアウト時に呼ぶ。
 * ログイン中の解答はDBに入った時点で localStorage から取り除くので、ここで消えるのは保存に失敗した解答だけ
 */
export function clearLocalHistory(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(STORAGE_KEY);
  answersInThisPage = [];
}

/**
 * 1ページで useQuizHistory を使う部品が複数あっても、DBへの取得は1回にまとめる。
 * 結果は保持しない。保持すると、ログアウトや別アカウントでのログイン後も前の人の履歴が残るため。
 */
let inflightServerHistory: Promise<QuizAnswer[]> | null = null;

function fetchServerHistory(): Promise<QuizAnswer[]> {
  if (!inflightServerHistory) {
    inflightServerHistory = fetchNextApiJson<QuizAnswer[]>("/api/quiz/history").finally(() => {
      inflightServerHistory = null;
    });
  }
  return inflightServerHistory;
}

/** 
 * ログイン直後にlocalStorageの履歴をDBへ一括同期し、成功したらlocalStorageをクリア 
 */
export async function syncLocalHistoryToServer(): Promise<void> {
  const local = loadFromStorage();
  if (local.length === 0) return;

  try {
    await fetchNextApiJson<{ synced: number }>("/api/quiz/history/sync", {
      method: "POST",
      body: { answers: local },
    });
    // 同期が成功したらlocalStorageをクリア
    localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.error("Failed to sync quiz history:", error);
  }
}

/**
 * @returns 
 * answers: QuizAnswer[]: クイズ回答履歴, 
 * addAnswer: (quizId: number, categoryId: number, isCorrect: boolean) => void: クイズ回答を追加, 
 * getLatestAnswer: (quizId: number) => QuizAnswer | null: 特定クイズの最新回答を取得, 
 * getAnswerHistory: (quizId: number) => QuizAnswer[]: 特定クイズの全回答履歴を取得, 
 * getCategoryStats: (categoryId: number) => { total: number, correct: number, incorrect: number }: 特定カテゴリの統計情報を取得, 
 */
export function useQuizHistory() {
  // DBの履歴は localStorage に書き戻さない。書き戻すと、ログアウト後に別アカウントでログインしたとき、
  // ログイン時の同期（syncLocalHistoryToServer）が前の人の履歴を新しいアカウントのDBに登録してしまう
  const [localAnswers, setLocalAnswers] = useState<QuizAnswer[]>([]);
  const [serverAnswers, setServerAnswers] = useState<QuizAnswer[]>([]);
  /** DBの履歴の取得が終わったか（未ログインで 401 のときや失敗したときも true）。終わる前は状態が未確定 */
  const [isLoaded, setIsLoaded] = useState(false);

  const answers = useMemo(
    () => (serverAnswers.length > 0 ? mergeQuizHistory(serverAnswers, localAnswers) : localAnswers),
    [serverAnswers, localAnswers],
  );

  /**
   * まず localStorage の履歴を出し、DBの履歴が取れたら合わせる。
   * 未ログインなら 401 が返るので、localStorage の履歴だけを使う。
   */
  useEffect(() => {
    setLocalAnswers(loadLocalAnswers());

    let cancelled = false;
    fetchServerHistory()
      .then((server) => {
        if (!cancelled) setServerAnswers(server);
      })
      .catch((err) => {
        if ((err as { response?: { status?: number } }).response?.status === 401) return;
        console.error("Failed to fetch quiz history:", err);
      })
      .finally(() => {
        if (!cancelled) setIsLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const addAnswer = useCallback(
    (quizId: number, categoryId: number, isCorrect: boolean): void => {
      const newAnswer: QuizAnswer = {
        quizId,
        categoryId,
        isCorrect,
        answeredAt: new Date().toISOString(),
      };

      // 応答を待つあいだに再読み込みしても解答が消えないよう、まず localStorage に入れる
      appendToStorage(newAnswer);
      answersInThisPage = [...answersInThisPage, newAnswer];
      setLocalAnswers((prev) => [...prev, newAnswer]);

      // ログイン状態は httpOnly の session cookie で画面から見えないため、いつも送る。
      // DBに入ったら（ログイン中なら）localStorage から取り除く。残すと、同じブラウザで別のアカウントに
      // ログインしたとき、ログイン時の同期（syncLocalHistoryToServer）がその解答を別のアカウントのDBに登録してしまう。
      // 未ログイン（401）や保存の失敗では localStorage に残し、ログインしたときに同期する。
      // ログイン中に保存が失敗して残った解答は、ログアウト時（clearLocalLearningData）に消える
      fetchNextApiJson<{ id: number } | { message: "already exists" }>(
        "/api/quiz/history",
        {
          method: "POST",
          body: newAnswer,
        },
      )
        .then(() => removeFromStorage(newAnswer))
        .catch((err) => {
          if ((err as { response?: { status?: number } }).response?.status === 401) return;
          console.error("Failed to save answer to server:", err);
        });
    },
    []
  );

  /** 特定クイズの最新回答を取得 */
  const getLatestAnswer = useCallback(
    (quizId: number): QuizAnswer | null => {
      const filtered = answers.filter((a) => a.quizId === quizId);
      return filtered.length > 0 ? filtered[filtered.length - 1] : null;
    },
    [answers]
  );

  /** 特定クイズの全回答履歴を取得 */
  const getAnswerHistory = useCallback(
    (quizId: number): QuizAnswer[] => {
      return answers.filter((a) => a.quizId === quizId);
    },
    [answers]
  );

  /** 特定カテゴリの統計情報 */
  const getCategoryStats = useCallback(
    (categoryId: number) => {
      const categoryAnswers = answers.filter(
        (a) => a.categoryId === categoryId
      );
      const latestByQuiz = new Map<number, QuizAnswer>();
      categoryAnswers.forEach((a) => latestByQuiz.set(a.quizId, a));

      const total = latestByQuiz.size;
      const correct = Array.from(latestByQuiz.values()).filter(
        (a) => a.isCorrect
      ).length;

      return { total, correct, incorrect: total - correct };
    },
    [answers]
  );


  return {
    answers,
    isLoaded,
    addAnswer,
    getLatestAnswer,
    getAnswerHistory,
    getCategoryStats,
  };
}
