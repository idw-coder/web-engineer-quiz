'use client';

import type { BookMenuGroup } from '@/lib/books';
import { fetchNextApiJson } from '@/lib/nextApiClient';
import { cn } from '@/lib/utils';
import { identicon } from '@dicebear/collection';
import { createAvatar } from '@dicebear/core';
import { Button, IconButton } from '@mui/material';
import {
  ArrowRight,
  Bell,
  BookOpen,
  Bookmark,
  ChevronDown,
  CreditCard,
  Library,
  LogIn,
  Menu,
  NotebookTabs,
  RotateCcw,
  Search,
  Shield,
  User as UserIcon,
  Wrench,
  X,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

interface HeaderNavProps {
  bookGroups: BookMenuGroup[];
}

interface MeResponse {
  user: {
    id: string;
    name: string;
    email: string;
  };
  role?: string;
}

type DropdownId = 'quiz' | 'books';

// ポインターが横切っただけで開いたり切り替わったりしないように待つ時間。
// 閉じるまでと切り替えの500msは、NN/gの指針に合わせた
const HOVER_OPEN_MS = 200;
const HOVER_SWITCH_MS = 500;
const HOVER_CLOSE_MS = 500;

export default function HeaderNav({ bookGroups }: HeaderNavProps) {
  const [open, setOpen] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [showTech, setShowTech] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<DropdownId | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingHoverId = useRef<DropdownId | null>(null);
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (searchParams.get('mode') === 'entry') {
      sessionStorage.setItem('entry', '1');
    }
    setShowTech(sessionStorage.getItem('entry') === '1');
  }, [searchParams]);

  useEffect(() => {
    clearTimeout(hoverTimer.current);
    setOpen(false);
    setOpenDropdown(null);

    // 以前のログイン方式で localStorage に保存していた JWT（最大7日有効）とユーザー情報の控えを消す。
    // もう使わないのに残すと、XSS で盗まれる危険（JWT）や古い role（控え）だけが残るため
    localStorage.removeItem('token');
    localStorage.removeItem('user');

    // ログイン状態は httpOnly の session cookie で、画面の JavaScript からは見えない。
    // そのため毎回 /api/auth/me に聞く（200ならログイン中、401なら未ログイン）
    let active = true;

    void (async () => {
      try {
        const response = await fetchNextApiJson<MeResponse>('/api/auth/me');
        if (!active) return;

        const role = response.role ?? 'user';
        setIsLoggedIn(true);
        setUserEmail(response.user.email);
        setIsAdmin(role === 'admin');
      } catch (error) {
        if (!active) return;

        const status = (error as { response?: { status?: number } }).response?.status;
        if (status === 401 || status === 404) {
          localStorage.removeItem('token');
          localStorage.removeItem('user');
        }
        setIsLoggedIn(false);
        setUserEmail(null);
        setIsAdmin(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [pathname]);

  // モバイルメニューはオーバーレイなので、Escで閉じられないと閉じ方が分からなくなる
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  const avatarSvg = useMemo(() => {
    if (!userEmail) return null;
    const svg = createAvatar(identicon, { seed: userEmail, size: 32 }).toString();
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }, [userEmail]);

  // 現在のページの場合だけ疑似要素のアンダーラインを表示
  const linkClass = (active = false) =>
    cn(
      'relative flex items-center gap-2.5 px-4 py-3 text-sm font-bold transition-colors hover:text-brand-blue lg:px-3 lg:py-2',
      'after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:origin-left after:scale-x-0 after:bg-brand-blue after:transition-transform',
      active ? 'text-brand-blue after:scale-x-100' : 'text-ink lg:text-ink-body',
    );
  const iconClass = 'size-4 text-ink-muted shrink-0';
  const closeMenu = () => {
    clearTimeout(hoverTimer.current);
    setOpen(false);
    setOpenDropdown(null);
  };

  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  // 開いているメニューの中にフォーカスがある間は、マウスの動きで閉じたり切り替えたりしない
  const setDropdownByHover = (next: DropdownId | null) => {
    setOpenDropdown((current) => {
      const panelRoot = document.activeElement?.closest('[data-nav-dropdown]');
      const focusedId = panelRoot?.getAttribute('data-nav-dropdown');
      return current && focusedId === current ? current : next;
    });
  };

  const handleHoverStart = (id: DropdownId) => {
    clearTimeout(hoverTimer.current);
    if (openDropdown === id) return;
    pendingHoverId.current = id;
    hoverTimer.current = setTimeout(
      () => setDropdownByHover(id),
      openDropdown ? HOVER_SWITCH_MS : HOVER_OPEN_MS,
    );
  };

  const handleHoverEnd = () => {
    clearTimeout(hoverTimer.current);
    pendingHoverId.current = null;
    hoverTimer.current = setTimeout(() => setDropdownByHover(null), HOVER_CLOSE_MS);
  };

  const handleOpenChange = (id: DropdownId, next: boolean) => {
    // 閉じる側は、別のメニューの表示や予約中のタイマーに触らない
    if (!next && openDropdown !== id && pendingHoverId.current !== id) return;
    clearTimeout(hoverTimer.current);
    pendingHoverId.current = null;
    setOpenDropdown((current) => (next ? id : current === id ? null : current));
  };

  const bookCount = bookGroups.reduce((total, group) => total + group.books.length, 0);

  return (
    <div className="lg:static">
      <IconButton
        className="lg:hidden"
        aria-label={open ? 'メニューを閉じる' : 'メニューを開く'}
        aria-expanded={open}
        aria-controls="header-nav"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <X className="size-5" /> : <Menu className="size-5" />}
      </IconButton>

      <nav
        id="header-nav"
        className={`
          fixed inset-x-0 top-14 z-50 border-b border-cream-line bg-cream-deep/96 shadow-[0_18px_40px_rgba(35,35,35,0.08)] backdrop-blur-xl
          lg:static lg:flex lg:items-center lg:gap-1 lg:border-0 lg:bg-transparent lg:shadow-none lg:backdrop-blur-none
          ${open ? 'block' : 'hidden lg:flex'}
        `}
      >
        <NavDropdown
          id="quiz"
          open={openDropdown === 'quiz'}
          onHoverStart={handleHoverStart}
          onHoverEnd={handleHoverEnd}
          onOpenChange={handleOpenChange}
          label="クイズ"
          panelClassName="left-1/2 w-56 -translate-x-1/2"
          trigger={
            <Link
              href="/#categories"
              className={cn(
                linkClass(pathname === '/' || pathname.startsWith('/quiz')),
                'lg:pr-1',
              )}
              onClick={closeMenu}
            >
              <BookOpen className={iconClass} />
              クイズ
            </Link>
          }
        >
          <div className="p-1.5">
            <Link
              href="/#categories"
              className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-bold text-ink-body transition-colors hover:bg-cream-deep hover:text-brand-blue"
              onClick={closeMenu}
            >
              <BookOpen className="size-4 text-brand-blue" />
              クイズ一覧
            </Link>
            <Link
              href="/quiz/bookmarks"
              className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-bold text-ink-body transition-colors hover:bg-[#fff2cd] hover:text-[#b06f00]"
              onClick={closeMenu}
            >
              <Bookmark className="size-4 text-[#f3bf55]" />
              ブックマーク
            </Link>
            <Link
              href="/quiz/review"
              className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-bold text-ink-body transition-colors hover:bg-rose-50 hover:text-rose-600"
              onClick={closeMenu}
            >
              <RotateCcw className="size-4 text-rose-500" />
              復習
            </Link>
            <Link
              href="/search"
              className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-bold text-ink-body transition-colors hover:bg-cream-deep hover:text-brand-blue"
              onClick={closeMenu}
            >
              <Search className="size-4 text-brand-red" />
              問題を検索
            </Link>
          </div>
        </NavDropdown>
        <NavDropdown
          id="books"
          open={openDropdown === 'books'}
          onHoverStart={handleHoverStart}
          onHoverEnd={handleHoverEnd}
          onOpenChange={handleOpenChange}
          label="教科書"
          // トリガー中心だと画面端からはみ出すので、ヘッダーの右端に揃える
          className="lg:static"
          panelClassName="right-6 w-[46rem] max-w-[calc(100vw-3rem)]"
          trigger={
            <Link
              href="/books"
              className={cn(linkClass(pathname.startsWith('/books')), 'lg:pr-1')}
              onClick={closeMenu}
            >
              <Library className={iconClass} />
              教科書
            </Link>
          }
        >
          <div className="columns-4 gap-4 px-4 pb-3 pt-4">
            {bookGroups.map((group) => (
              <section key={group.label} className="mb-4 break-inside-avoid">
                <h2 className="px-2 pb-1 text-xs font-bold text-ink-muted">{group.label}</h2>
                <ul>
                  {group.books.map((book) => {
                    const href = `/books/${book.bookSlug}`;
                    const isCurrent = pathname === href || pathname.startsWith(`${href}/`);
                    return (
                      <li key={book.bookSlug}>
                        <Link
                          href={href}
                          aria-current={pathname === href ? 'page' : isCurrent ? 'true' : undefined}
                          className={cn(
                            'block rounded-md px-2 py-1.5 text-sm font-semibold transition-colors hover:bg-cream-deep hover:text-brand-blue',
                            isCurrent
                              ? 'text-brand-blue underline underline-offset-4'
                              : 'text-ink',
                          )}
                          onClick={closeMenu}
                        >
                          {book.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
          <div className="border-t border-cream-line px-4 py-2">
            <Link
              href="/books"
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-bold text-brand-blue hover:underline"
              onClick={closeMenu}
            >
              教科書一覧（全{bookCount}冊）
              <ArrowRight className="size-3.5" />
            </Link>
          </div>
        </NavDropdown>
        <Link
          href="/cheatsheets"
          className={linkClass(pathname.startsWith('/cheatsheets'))}
          onClick={closeMenu}
        >
          <NotebookTabs className={iconClass} />
          チートシート
        </Link>
        <Link href="/#news" className={linkClass(false)} onClick={closeMenu}>
          <Bell className={iconClass} />
          お知らせ
        </Link>
        <Link href="/payment" className={linkClass(pathname === '/payment')} onClick={closeMenu}>
          <CreditCard className={iconClass} />
          プラン
        </Link>
        {/* entryのURLのみ表示 */}
        {showTech && (
          <Link
            href="/about/tech"
            className={linkClass(pathname === '/about/tech')}
            onClick={closeMenu}
          >
            <Wrench className={iconClass} />
            技術構成
          </Link>
        )}
        {isAdmin && (
          <Link
            href="/admin"
            className={linkClass(pathname.startsWith('/admin'))}
            onClick={closeMenu}
          >
            <Shield className={iconClass} />
            管理
          </Link>
        )}
        {isLoggedIn ? (
          <Link
            href="/profile"
            className={cn(linkClass(pathname === '/profile'), 'lg:ml-1')}
            aria-label="プロフィール"
            onClick={closeMenu}
          >
            {avatarSvg ? (
              <Image
                src={avatarSvg}
                alt=""
                width={16}
                height={16}
                className="rounded-full border bg-muted size-4 lg:size-7"
                unoptimized
              />
            ) : (
              <UserIcon className={iconClass} />
            )}
            <span className="lg:hidden">プロフィール</span>
          </Link>
        ) : (
          <>
            <Link
              href="/login"
              className={cn(linkClass(pathname === '/login'), 'lg:hidden')}
              onClick={closeMenu}
            >
              <LogIn className={iconClass} />
              ログイン
            </Link>
            <Button
              component={Link}
              href="/login"
              className={cn(linkClass(pathname === '/login'), 'hidden lg:inline-flex')}
              onClick={closeMenu}
            >
              ログイン
            </Button>
          </>
        )}
      </nav>
    </div>
  );
}

interface NavDropdownProps {
  id: DropdownId;
  label: string;
  open: boolean;
  onHoverStart: (id: DropdownId) => void;
  onHoverEnd: () => void;
  onOpenChange: (id: DropdownId, open: boolean) => void;
  trigger: ReactNode;
  className?: string;
  panelClassName: string;
  children: ReactNode;
}

/**
 * PC幅だけで開くメニュー。マウスはホバー、キーボードとタッチは矢印ボタンで開く。
 * リンクへのフォーカスでは開かない（Tabで通過するたびに全項目を通ることになるため）。
 */
function NavDropdown({
  id,
  label,
  open,
  onHoverStart,
  onHoverEnd,
  onOpenChange,
  trigger,
  className,
  panelClassName,
  children,
}: NavDropdownProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const openedAt = useRef(0);
  const isMouseOver = useRef(false);
  const panelId = `header-${id}-menu`;

  useEffect(() => {
    if (open) openedAt.current = Date.now();
  }, [open]);

  useEffect(() => {
    // ホバーで開くのを待っている間も、Escで取り消せるように常に登録する
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (open && rootRef.current?.contains(document.activeElement)) buttonRef.current?.focus();
      onOpenChange(id, false);
    };
    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onOpenChange(id, false);
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  });

  return (
    <div
      ref={rootRef}
      data-nav-dropdown={id}
      className={cn('relative lg:flex lg:items-center', className)}
      onPointerEnter={(event) => {
        if (event.pointerType !== 'mouse') return;
        isMouseOver.current = true;
        onHoverStart(id);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== 'mouse') return;
        isMouseOver.current = false;
        onHoverEnd();
      }}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          onOpenChange(id, false);
        }
      }}
    >
      {trigger}
      <button
        ref={buttonRef}
        type="button"
        aria-label={`${label}のメニュー`}
        aria-expanded={open}
        aria-controls={panelId}
        className="hidden size-7 items-center justify-center rounded-md text-ink-muted hover:text-brand-blue lg:flex"
        onClick={(event) => {
          // ホバーで開いた直後のクリックは、開くつもりのクリックなので閉じない。
          // キーボード操作（detail が0）とタッチは対象外
          const isMouseClick = isMouseOver.current && event.detail > 0;
          const justOpened =
            open && isMouseClick && Date.now() - openedAt.current < HOVER_SWITCH_MS;
          onOpenChange(id, !open || justOpened);
        }}
      >
        <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
      </button>
      <div
        id={panelId}
        className={cn(
          'absolute top-full z-50 hidden pt-2 transition duration-100 ease-out lg:block',
          open ? 'visible opacity-100' : 'invisible opacity-0',
          panelClassName,
        )}
      >
        <div className="max-h-[calc(100dvh-5.5rem)] overflow-y-auto rounded-[18px] border border-cream-line bg-cream-soft shadow-[0_24px_60px_rgba(35,35,35,0.14)]">
          {children}
        </div>
      </div>
    </div>
  );
}
