'use client';

import { useState, type ReactNode } from 'react';

/**
 * 問題一覧を畳む details。
 *
 * サーバー側で open={isFiltered} を直接渡すと、絞り込みを解除した瞬間に
 * open が false に変わって一覧が閉じる。初期値だけ決め、以降は利用者の開閉に任せる。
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
