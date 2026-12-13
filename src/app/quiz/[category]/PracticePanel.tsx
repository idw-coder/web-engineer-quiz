'use client';

import { useQuizBookmarks } from '@/hooks/useQuizBookmarks';
import { useQuizHistory } from '@/hooks/useQuizHistory';
import { getLastPractice } from '@/lib/lastPractice';
import {
  QUIZ_STATUS_DESCRIPTION,
  QUIZ_STATUS_LABELS,
  QUIZ_STATUS_ORDER,
  buildQuizStatusMap,
  getQuizStatus,
  type QuizStatus,
} from '@/lib/quizStatus';
import { saveRandomSession, type RandomQuizSession } from '@/lib/randomQuizSession';
import { cn } from '@/lib/utils';
import { Bookmark, History, Play, RotateCcw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import type { Quiz } from './page';
import { buildSections } from './quizSections';
import type { SectionTagConfig } from './sectionTagMap';

const QUIZ_COUNTS = [5, 10, 15, 20] as const;
type QuizCount = (typeof QUIZ_COUNTS)[number];

const STATUS_STYLES: Record<QuizStatus, { bar: string; text: string }> = {
  unanswered: { bar: 'bg-ink/20', text: 'text-ink-muted' },
  incorrect: { bar: 'bg-brand-red', text: 'text-brand-red-deep' },
  correctOnce: { bar: 'bg-brand-blue', text: 'text-brand-blue' },
  correctStreak: { bar: 'bg-emerald-500', text: 'text-emerald-700' },
};

const DEFAULT_STATUSES: QuizStatus[] = ['unanswered', 'incorrect'];

interface SavedFilters {
  statuses: QuizStatus[];
  /** 選んでいない分野。新しく分野が増えたときに既定で選ばれた状態にするため、選んだ側ではなく外した側を持つ */
  excludedSections: string[];
  bookmarkOnly: boolean;
  count: QuizCount;
}

const filtersKey = (categorySlug: string) => `practice_filters:${categorySlug}`;

function loadFilters(categorySlug: string): SavedFilters | null {
  try {
    const stored = localStorage.getItem(filtersKey(categorySlug));
    if (!stored) return null;
    const parsed = JSON.parse(stored) as Partial<SavedFilters>;
    return {
      statuses: (parsed.statuses ?? DEFAULT_STATUSES).filter((s) => QUIZ_STATUS_ORDER.includes(s)),
      excludedSections: parsed.excludedSections ?? [],
      bookmarkOnly: parsed.bookmarkOnly ?? false,
      count: QUIZ_COUNTS.includes(parsed.count as QuizCount) ? (parsed.count as QuizCount) : 10,
    };
  } catch {
    return null;
  }
}

function shuffle<T>(array: T[]): T[] {
  const shuffled = [...array];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ja-JP', {
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface PracticePanelProps {
  categoryId: number;
  categorySlug: string;
  quizzes: Quiz[];
  sectionTags: SectionTagConfig[];
}

export default function PracticePanel({
  categoryId,
  categorySlug,
  quizzes,
  sectionTags,
}: PracticePanelProps) {
  const router = useRouter();
  // 履歴の取得前に出題すると、解いた問題まで「未回答」として候補に入るので、取得が終わるまで開始させない
  const { answers, isLoaded: historyLoaded } = useQuizHistory();
  const { isBookmarked, bookmarks } = useQuizBookmarks();

  const [statuses, setStatuses] = useState<QuizStatus[]>(DEFAULT_STATUSES);
  const [excludedSections, setExcludedSections] = useState<string[]>([]);
  const [bookmarkOnly, setBookmarkOnly] = useState(false);
  const [count, setCount] = useState<QuizCount>(10);
  const [filtersLoaded, setFiltersLoaded] = useState(false);
  const [lastPractice, setLastPractice] = useState<RandomQuizSession | null>(null);

  // localStorage はサーバーで読めないので、表示後に前回の選択と前回の演習を読み込む
  useEffect(() => {
    const saved = loadFilters(categorySlug);
    if (saved) {
      setStatuses(saved.statuses);
      setExcludedSections(saved.excludedSections);
      setBookmarkOnly(saved.bookmarkOnly);
      setCount(saved.count);
    }
    setFiltersLoaded(true);
    setLastPractice(getLastPractice(categoryId));
  }, [categoryId, categorySlug]);

  useEffect(() => {
    if (!filtersLoaded) return;
    const filters: SavedFilters = { statuses, excludedSections, bookmarkOnly, count };
    try {
      localStorage.setItem(filtersKey(categorySlug), JSON.stringify(filters));
    } catch {
      // 保存できなくても、この画面での選択はそのまま使える
    }
  }, [filtersLoaded, categorySlug, statuses, excludedSections, bookmarkOnly, count]);

  const statusByQuiz = useMemo(() => buildQuizStatusMap(answers), [answers]);
  const sections = useMemo(
    () => (sectionTags.length > 0 ? buildSections(quizzes, sectionTags) : []),
    [quizzes, sectionTags],
  );

  const statusCounts = useMemo(() => {
    const counts: Record<QuizStatus, number> = {
      unanswered: 0,
      incorrect: 0,
      correctOnce: 0,
      correctStreak: 0,
    };
    for (const quiz of quizzes) counts[getQuizStatus(statusByQuiz, quiz.id)] += 1;
    return counts;
  }, [quizzes, statusByQuiz]);

  const hasBookmarksHere = useMemo(
    () => bookmarks.some((b) => b.categoryId === categoryId),
    [bookmarks, categoryId],
  );

  // 前回ブックマークで絞っていても、このカテゴリーのブックマークを全部外していたらチェックボックスは出ない。
  // そのまま絞り込みが効くと理由の分からない0件になるので、ブックマークがあるときだけ効かせる
  const effectiveBookmarkOnly = bookmarkOnly && hasBookmarksHere;

  /** 状態とブックマークの条件だけを満たすか。分野ごとの件数表示にも使う */
  const matchesBaseFilters = (quiz: Quiz) =>
    statuses.includes(getQuizStatus(statusByQuiz, quiz.id)) &&
    (!effectiveBookmarkOnly || isBookmarked(quiz.id));

  // 問題数は多くても数百なので、毎回の描画で数え直しても重くない
  const allowedBySection =
    sections.length <= 1
      ? null
      : new Set(
          sections
            .filter((section) => !excludedSections.includes(section.slug))
            .flatMap((section) => section.quizzes.map((quiz) => quiz.id)),
        );
  const candidates = quizzes.filter(
    (quiz) => matchesBaseFilters(quiz) && (!allowedBySection || allowedBySection.has(quiz.id)),
  );

  const toggleStatus = (status: QuizStatus) =>
    setStatuses((prev) =>
      prev.includes(status) ? prev.filter((s) => s !== status) : [...prev, status],
    );

  const toggleSection = (slug: string) =>
    setExcludedSections((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug],
    );

  const startSession = (items: { id: number; question: string }[], sessionCount: number) => {
    const session: RandomQuizSession = {
      quizzes: items.map((q) => ({ id: q.id, categorySlug, question: q.question })),
      currentIndex: 0,
      answers: [],
      settings: { categoryId, count: sessionCount },
      source: 'practice',
    };
    saveRandomSession(session);
    router.push(`/quiz/${categorySlug}/${items[0].id}`);
  };

  const handleStart = () => {
    if (!historyLoaded || candidates.length === 0) return;
    startSession(shuffle(candidates).slice(0, count), count);
  };

  const lastWrong = useMemo(() => {
    if (!lastPractice) return [];
    const wrongIds = new Set(lastPractice.answers.filter((a) => !a.isCorrect).map((a) => a.quizId));
    return lastPractice.quizzes.filter((q) => wrongIds.has(q.id));
  }, [lastPractice]);

  const handleShowLastResult = () => {
    if (!lastPractice) return;
    // 演習中のセッション（sessionStorage）を上書きしないよう、結果画面には前回の演習を localStorage から読ませる
    router.push(`/quiz/random?completed=1&last=${categoryId}`);
  };

  const handleRetryLastWrong = () => {
    if (lastWrong.length === 0) return;
    startSession(lastWrong, lastWrong.length);
  };

  const total = quizzes.length;
  const lastCorrect = lastPractice?.answers.filter((a) => a.isCorrect).length ?? 0;

  return (
    <section aria-labelledby="practice-heading" className="space-y-5">
      <h2 id="practice-heading" className="sr-only">
        演習
      </h2>

      {lastPractice && (
        <div className="rounded-lg border border-cream-line bg-cream-soft p-3 sm:p-4">
          <p className="mb-3 flex flex-wrap items-center justify-center gap-x-2 text-xs text-ink-body sm:text-sm">
            <History className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
            <span>前回の演習</span>
            {lastPractice.finishedAt && <span>{formatDateTime(lastPractice.finishedAt)}</span>}
            <span>
              {lastPractice.answers.length}問中{lastCorrect}問正解
            </span>
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={handleShowLastResult}
              className="min-h-10 rounded-full bg-brand-blue px-4 text-sm font-bold text-white transition-colors hover:bg-brand-blue-deep"
            >
              前回の結果を見る
            </button>
            <button
              type="button"
              onClick={handleRetryLastWrong}
              disabled={lastWrong.length === 0}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-brand-blue px-4 text-sm font-bold text-white transition-colors hover:bg-brand-blue-deep disabled:cursor-not-allowed disabled:bg-ink/15 disabled:text-ink-muted"
            >
              <RotateCcw className="size-4" aria-hidden="true" />
              {lastWrong.length > 0
                ? `前回間違えた${lastWrong.length}問を解き直す`
                : '前回は全問正解'}
            </button>
          </div>
        </div>
      )}

      {/* 進捗 */}
      <div>
        <dl className="grid grid-cols-4 text-center">
          {QUIZ_STATUS_ORDER.map((status) => (
            <div key={status} className="min-w-0">
              <dt className={cn('text-[11px] font-bold sm:text-xs', STATUS_STYLES[status].text)}>
                {QUIZ_STATUS_LABELS[status]}
              </dt>
              <dd
                className={cn(
                  'text-2xl font-black tabular-nums sm:text-3xl',
                  STATUS_STYLES[status].text,
                )}
              >
                {statusCounts[status]}
              </dd>
            </div>
          ))}
        </dl>
        <div
          className="mt-2 flex h-2 overflow-hidden rounded-full bg-ink/10"
          role="img"
          aria-label={QUIZ_STATUS_ORDER.map(
            (s) => `${QUIZ_STATUS_LABELS[s]}${statusCounts[s]}問`,
          ).join('、')}
        >
          {total > 0 &&
            QUIZ_STATUS_ORDER.map((status) =>
              statusCounts[status] > 0 ? (
                <div
                  key={status}
                  className={STATUS_STYLES[status].bar}
                  style={{ width: `${(statusCounts[status] / total) * 100}%` }}
                />
              ) : null,
            )}
        </div>
      </div>

      {/* 絞り込み */}
      <div className="space-y-4 rounded-lg border border-cream-line bg-white p-3 sm:p-4">
        <fieldset>
          <legend className="mb-2 text-sm font-bold text-ink">出題対象</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {QUIZ_STATUS_ORDER.map((status) => (
              <label key={status} className="inline-flex min-h-8 items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-brand-blue"
                  checked={statuses.includes(status)}
                  onChange={() => toggleStatus(status)}
                />
                {QUIZ_STATUS_LABELS[status]}
              </label>
            ))}
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">{QUIZ_STATUS_DESCRIPTION}</p>
          {hasBookmarksHere && (
            <label className="mt-2 inline-flex min-h-8 items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-brand-blue"
                checked={bookmarkOnly}
                onChange={(e) => setBookmarkOnly(e.target.checked)}
              />
              <Bookmark className="size-3.5 text-ink-muted" aria-hidden="true" />
              ブックマークした問題だけ
            </label>
          )}
        </fieldset>

        {/* 分野が「その他」だけのときは選んでも結果が変わらないので出さない */}
        {sections.length > 1 && (
          <div className="relative border-t border-cream-line pt-4">
            <fieldset>
              <legend className="mb-2 text-sm font-bold text-ink">分野</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {sections.map((section) => {
                  const matched = section.quizzes.filter(matchesBaseFilters).length;
                  return (
                    <label
                      key={section.slug}
                      className="inline-flex min-h-8 items-center gap-1.5 text-sm"
                    >
                      <input
                        type="checkbox"
                        className="size-4 accent-brand-blue"
                        checked={!excludedSections.includes(section.slug)}
                        onChange={() => toggleSection(section.slug)}
                      />
                      {section.label}
                      <span
                        className={cn(
                          'text-xs tabular-nums',
                          matched > 0 ? 'text-brand-blue' : 'text-ink-muted',
                        )}
                      >
                        {matched}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            {/* legend は fieldset の最初の子でないといけないので、ボタンは外に置いて右上に重ねる */}
            <div className="absolute right-0 top-3 flex gap-1">
              <button
                type="button"
                onClick={() => setExcludedSections([])}
                className="min-h-8 rounded px-2 text-xs font-bold text-brand-blue hover:bg-brand-blue-tint"
              >
                全選択
              </button>
              <button
                type="button"
                onClick={() => setExcludedSections(sections.map((s) => s.slug))}
                className="min-h-8 rounded px-2 text-xs font-bold text-brand-blue hover:bg-brand-blue-tint"
              >
                全解除
              </button>
            </div>
          </div>
        )}

        <div className="border-t border-cream-line pt-4">
          <fieldset>
            <legend className="mb-2 text-sm font-bold text-ink">出題数</legend>
            <div className="flex flex-wrap gap-2">
              {QUIZ_COUNTS.map((n) => (
                <label
                  key={n}
                  className={cn(
                    'inline-flex min-h-9 cursor-pointer items-center rounded-full border px-4 text-sm font-bold transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-blue',
                    count === n
                      ? 'border-brand-blue bg-brand-blue-tint text-brand-blue'
                      : 'border-cream-line text-ink-body hover:border-brand-blue/40',
                  )}
                >
                  <input
                    type="radio"
                    name="practice-count"
                    className="sr-only"
                    checked={count === n}
                    onChange={() => setCount(n)}
                  />
                  {n}問
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      </div>

      {/* 絞り込みが長くなっても押せるよう、パネルを見ているあいだは画面下に固定する */}
      <div className="sticky bottom-3 z-10">
        <button
          type="button"
          onClick={handleStart}
          disabled={!historyLoaded || candidates.length === 0}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-brand-blue px-6 text-base font-black text-white shadow-[0_12px_28px_rgba(9,103,201,0.24)] transition-colors hover:bg-brand-blue-deep disabled:cursor-not-allowed disabled:bg-ink/15 disabled:text-ink-muted disabled:shadow-none"
        >
          {!historyLoaded ? (
            '解答履歴を読み込み中…'
          ) : candidates.length === 0 ? (
            // 0件の理由が分かるよう、何を直せば出題できるかを出し分ける
            quizzes.length === 0 ? (
              'まだ問題がありません'
            ) : statuses.length === 0 ? (
              '出題対象を1つ以上選んでください'
            ) : allowedBySection && allowedBySection.size === 0 ? (
              '分野を1つ以上選んでください'
            ) : (
              '条件に合う問題がありません'
            )
          ) : (
            <>
              <Play className="size-4" aria-hidden="true" />
              {candidates.length}問から{Math.min(count, candidates.length)}問を解く
            </>
          )}
        </button>
      </div>
    </section>
  );
}
