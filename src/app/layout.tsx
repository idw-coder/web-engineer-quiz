import type { Metadata } from 'next';
import { Dela_Gothic_One, Zen_Maru_Gothic } from 'next/font/google';
import { Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import Script from 'next/script';
import { ThemeProvider } from '@mui/material/styles';
import { AppRouterCacheProvider } from '@mui/material-nextjs/v15-appRouter';
import './globals.css';

// 見出し専用のディスプレイ書体。日本語グリフはGoogle Fontsのunicode-range分割で必要分のみ配信される
const delaGothicOne = Dela_Gothic_One({
  weight: '400',
  subsets: ['latin'],
  preload: false,
  display: 'swap',
  variable: '--font-dela',
});

// 本文・UI用の丸ゴシック。用途ごとの太さを実ウェイトで配信する
const zenMaruGothic = Zen_Maru_Gothic({
  weight: ['400', '500', '700', '900'],
  subsets: ['latin'],
  preload: false,
  display: 'swap',
  variable: '--font-zen-maru',
});

import GoogleAdSense, { HideAdsForEntry } from '@/components/GoogleAdSense';
import HeaderNav from '@/components/HeaderNav';
import HeaderSearch from '@/components/HeaderSearch';
import { getAllBooks, getBookMenuGroups } from '@/lib/books';
import { SITE_URL } from '@/lib/site';
import theme from '@/theme';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: 'ウェブエンジニア問題集 | HTML/CSS/React/Node.js 無料学習サイト',
  description:
    'ウェブ開発に必要なHTML、CSS、JavaScript、React、Node.jsを4択クイズで学べる無料学習プラットフォーム。初学者から実務経験者まで、問題を解きながらスキルアップできます。',
  keywords: [
    'React',
    'HTML',
    'CSS',
    'JavaScript',
    'Node.js',
    'ウェブ開発',
    '学習',
    '問題集',
    'クイズ',
    '無料',
  ],
  openGraph: {
    title: 'ウェブエンジニア問題集 | HTML/CSS/React/Node.js 無料学習サイト',
    description:
      'ウェブ開発に必要なHTML、CSS、JavaScript、React、Node.jsを4択クイズで学べる無料学習プラットフォーム。',
    type: 'website',
    locale: 'ja_JP',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'ウェブエンジニア問題集 | HTML/CSS/React/Node.js 無料学習サイト',
    description:
      'ウェブ開発に必要なHTML、CSS、JavaScript、React、Node.jsを4択クイズで学べる無料学習プラットフォーム。',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const clientId = process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID;
  const adSlot = process.env.NEXT_PUBLIC_ADSENSE_SLOT;
  const isDevelopment = process.env.NODE_ENV === 'development';
  const headerBooks = getAllBooks().map((book) => ({
    bookSlug: book.bookSlug,
    title: book.title,
    description: book.description,
  }));

  return (
    <html lang="ja" data-scroll-behavior="smooth">
      <head>
        {clientId && !isDevelopment && (
          <link rel="preconnect" href="https://pagead2.googlesyndication.com" />
        )}
      </head>
      <body className={`app-font ${delaGothicOne.variable} ${zenMaruGothic.variable}`}>
        <AppRouterCacheProvider options={{ enableCssLayer: true }}>
          <ThemeProvider theme={theme}>
            {clientId && !isDevelopment && (
              <Script
                src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${clientId}`}
                crossOrigin="anonymous"
                strategy="afterInteractive"
              />
            )}
            <HideAdsForEntry />
            {/* ヘッダーにロゴ・検索・ナビが並ぶため、キーボード操作では本文まで到達するのに手数がかかる */}
            <a
              href="#main"
              className="sr-only rounded-md bg-brand-blue px-4 py-2 text-sm font-bold text-white focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60]"
            >
              本文へスキップ
            </a>
            <header className="sticky top-0 z-50 border-b border-cream-line bg-cream-deep/88 backdrop-blur-xl">
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-ink/10" />
              <div className="relative mx-auto flex h-14 max-w-7xl items-center gap-1 px-3 md:h-16 md:gap-2 md:px-6">
                <Link
                  href="/"
                  aria-label="ウェブエンジニア問題集 トップページ"
                  className="group flex shrink-0 items-center gap-1 rounded-lg text-ink transition-colors hover:text-brand-blue focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-blue md:gap-2"
                >
                  <Image
                    src="/images/logo-sample.svg"
                    alt=""
                    width={961}
                    height={180}
                    priority
                    className="h-[42px] w-auto md:h-12"
                  />
                  <span className="sr-only">
                    ウェブエンジニア問題集
                  </span>
                </Link>
                <HeaderSearch
                  books={headerBooks}
                  className="min-w-0 flex-1 justify-end md:mx-4 md:justify-center"
                />
                <Suspense>
                  <HeaderNav bookGroups={getBookMenuGroups()} />
                </Suspense>
              </div>
            </header>
            <main id="main" tabIndex={-1} className="min-h-screen focus:outline-none">
              {children}
            </main>
            <footer className="bg-cream-deep border-t border-cream-line px-4 py-6 md:px-6 md:py-8">
              <div className="max-w-6xl mx-auto">
                <div className="max-w-[280px] mx-auto mb-4 md:max-w-[468px] md:mb-6 min-h-[80px] md:min-h-[100px] overflow-hidden">
                  <GoogleAdSense adSlot={adSlot} />
                </div>
                <div className="mb-4 flex flex-wrap justify-center gap-2">
                  <a
                    href="https://x.com/web_eng_quiz"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="ウェブエンジニア問題集の公式Xアカウントをフォロー"
                    className="inline-flex items-center gap-2 rounded-full bg-black text-white px-4 py-2 text-xs md:text-sm font-semibold hover:opacity-85 transition"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                      className="size-4 fill-current"
                    >
                      <path d="M18.244 2H21.5l-7.5 8.57L22.5 22h-6.844l-5.356-7.01L4.2 22H.944l8.02-9.164L.5 2h7.02l4.84 6.398L18.244 2zm-1.2 18h1.88L7.02 4H5.02l12.024 16z" />
                    </svg>
                    Xでフォロー
                  </a>
                  <a
                    href="https://www.youtube.com/@weeklyprogrammingjp"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="毎週プログラミングのYouTubeチャンネルを見る"
                    className="inline-flex items-center gap-2 rounded-full bg-[#ff0000] px-4 py-2 text-xs font-semibold text-white transition hover:opacity-85 md:text-sm"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                      className="size-4 fill-current"
                    >
                      <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8ZM9.6 15.6V8.4L15.8 12l-6.2 3.6Z" />
                    </svg>
                    YouTubeを見る
                  </a>
                </div>
                {/* サイト説明ページへの導線がヘッダーになく、内部リンクが1本も張られていなかったため
                    フッターにまとめて置く（回遊とクロール経路の確保） */}
                <nav aria-label="フッターナビゲーション" className="mb-4">
                  <ul className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs md:text-sm">
                    {[
                      { href: '/', label: 'ホーム' },
                      { href: '/#categories', label: 'クイズカテゴリ' },
                      { href: '/books', label: '教科書' },
                      { href: '/quiz/random', label: '腕試しテスト' },
                      { href: '/search', label: '検索' },
                      { href: '/about', label: 'このサイトについて' },
                    ].map((item) => (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          className="text-ink-muted transition-colors hover:text-brand-blue hover:underline"
                        >
                          {item.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </nav>
                <div className="text-center text-ink-muted text-xs md:text-sm">
                  <p className="mb-2 text-[11px] leading-5 md:text-xs">
                    掲載している製品名・ロゴは各権利者の商標です。本サイトは各権利者と提携しておらず、承認も受けていません。
                    <Link href="/about#trademarks" className="ml-1 underline hover:text-brand-blue">
                      ロゴの出典
                    </Link>
                  </p>
                  <p>&copy; 2026 ウェブエンジニア問題集. All rights reserved.</p>
                </div>
              </div>
            </footer>
          </ThemeProvider>
        </AppRouterCacheProvider>
      </body>
    </html>
  );
}
