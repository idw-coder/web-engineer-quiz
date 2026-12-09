export interface QuizAnswer {
  quizId: number;
  categoryId: number;
  isCorrect: boolean;
  answeredAt: string;
}

/**
 * DBに入った answered_at は秒未満が丸められている可能性がある（MySQL の DATETIME は既定で秒単位、
 * 端数は四捨五入）。そのため時刻の完全一致では、localStorage とDBに両方ある同じ解答を同一と判定できない。
 * 同じ問題・同じ正誤で、時刻の差がこの範囲に収まるものを同じ解答とみなす。
 */
const SAME_ANSWER_TOLERANCE_MS = 1000;

function toTime(answer: QuizAnswer): number {
  const time = Date.parse(answer.answeredAt);
  return Number.isNaN(time) ? 0 : time;
}

/**
 * DBの履歴と localStorage の履歴を1本にまとめ、古い順に並べて返す。
 *
 * ログイン時の同期は localStorage を空にするので、ログイン済みの人の過去の解答はDBにしかない。
 * 一方、解答のたびに localStorage にも保存しているため、同期後の解答は両方に入る。
 * 呼び出し側は「配列の最後が最新」という前提で使うので、並び順もここで揃える。
 */
export function mergeQuizHistory(server: QuizAnswer[], local: QuizAnswer[]): QuizAnswer[] {
  const serverTimesByKey = new Map<string, number[]>();
  for (const answer of server) {
    const key = `${answer.quizId}:${answer.isCorrect}`;
    const times = serverTimesByKey.get(key);
    if (times) {
      times.push(toTime(answer));
    } else {
      serverTimesByKey.set(key, [toTime(answer)]);
    }
  }

  // DBの1件は localStorage の1件とだけ対応させる。使い回すと、1秒以内に続けて解いた2件がまとめて消える
  const localOnly = local.filter((answer) => {
    const times = serverTimesByKey.get(`${answer.quizId}:${answer.isCorrect}`);
    if (!times) return true;
    const time = toTime(answer);
    const matched = times.findIndex(
      (serverTime) => Math.abs(serverTime - time) <= SAME_ANSWER_TOLERANCE_MS,
    );
    if (matched === -1) return true;
    times.splice(matched, 1);
    return false;
  });

  return [...server, ...localOnly].sort((a, b) => toTime(a) - toTime(b));
}
