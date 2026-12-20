'use client';

import { useEffect, useState, type ReactNode } from 'react';

/**
 * 問題一覧を畳む details。
 *
 * サーバー側で open={isFiltered} を直接渡すと、絞り込みを解除した瞬間に
 * open が false に変わって一覧が閉じる。初期値だけ決め、以降は利用者の開閉に任せる。
 *
 * ページ内の href="#quiz-list" のリンクを押したとき、または #quiz-list 付きのURLで
 * 来たときは開く。同じハッシュのリンクを2回押すと hashchange が起きないため、クリックで判定する。
 */
export default function QuizListDisclosure({
  defaultOpen,
  className,
  children,
}: {
  defaultOpen: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  useEffect(() => {
    if (window.location.hash === '#quiz-list') setOpen(true);
    const handleClick = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest('a[href="#quiz-list"]')) {
        setOpen(true);
      }
    };
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, []);
  return (
    <details
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className={className}
    >
      {children}
    </details>
  );
}
