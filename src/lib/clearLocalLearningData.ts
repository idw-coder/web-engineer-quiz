import { clearLocalHistory } from '@/hooks/useQuizHistory';
import { clearAllLastPractice } from './lastPractice';

/**
 * ログアウト時に、ブラウザに残っている学習データ（解答履歴と前回の演習）を消す。
 * 消さないと、同じブラウザで次にログインした人に前の人の結果が見え、解答履歴はログイン時の同期でその人のDBに入る。
 * ブックマークはDBに保存する仕組みがまだなく、消すと元に戻せないので残す。
 */
export function clearLocalLearningData(): void {
  clearLocalHistory();
  clearAllLastPractice();
}
