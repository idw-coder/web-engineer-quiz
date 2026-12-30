import BookCard from '@/app/books/_components/BookCard';
import ReviewPromptCard from '@/components/ReviewPromptCard';
import { SectionHeading } from '@/components/SectionHeading';
import { TechBlogSection } from '@/components/TechBlogSection';
import { NewsList } from '@/components/news-list';
import { Button } from '@/components/ui/button';
import { getAllBooks, getChaptersByBook, isNewBook } from '@/lib/books';
import { getTodayInTokyo } from '@/lib/content-date';
import { getCachedTechBlogArticles } from '@/lib/server/techBlogArticles';
import { getQuizCategories } from '@/lib/server/quizCategories';
import { getQuizCategoryQuizzes } from '@/lib/server/quizCategoryQuizzes';
import { serializeJsonLd } from '@/lib/jsonLd';
import { SITE_URL } from '@/lib/site';
import {
  ArrowRight,
  Atom,
  BadgeCheck,
  Braces,
  ChevronRight,
  Clock,
  Cloud,
  Code2,
  Container,
  Cpu,
  Database,
  FileCode2,
  FileType,
  Flame,
  GitBranch,
  Globe,
  Paintbrush,
  RotateCcw,
  Server,
  Shield,
  Sparkles,
  Target,
  Terminal,
  TrendingUp,
  UserCircle,
  type LucideIcon,
} from 'lucide-react';
import type { Metadata } from 'next';
import { unstable_cache } from 'next/cache';
import Image from 'next/image';
import Link from 'next/link';

// DBへ直接アクセスするため、ビルド時プリレンダの対象から外す。
// 静的化されるとビルド環境（DB到達不可）の結果がHTMLに焼き込まれてしまう。
export const dynamic = 'force-dynamic';

// 例外はキャッシュさせたくないので、try/catchはキャッシュの外側に置く。
const fetchQuizCountsBySlugs = unstable_cache(
  async (slugs: string[]): Promise<Record<string, number>> => {
    const { categories } = await getQuizCategories();

    const counts = await Promise.all(
      slugs.map(async (slug) => {
        const cat = categories.find((c) => c.slug === slug);
        if (!cat) return { slug, count: 0 };
        const { quizzes } = await getQuizCategoryQuizzes(cat.id);
        return { slug, count: quizzes.length };
      }),
    );

    return Object.fromEntries(counts.map(({ slug, count }) => [slug, count]));
  },
  ['home-quiz-counts'],
  { revalidate: 3600 },
);

async function getQuizCountsBySlugs(slugs: string[]): Promise<Record<string, number>> {
  try {
    return await fetchQuizCountsBySlugs(slugs);
  } catch (error) {
    // 失敗時はトップの問題数表示ごと消える。ログはこの1行だけが手がかりになる。
    console.error('[home] Failed to fetch quiz counts; hiding quiz stats.', error);
    return Object.fromEntries(slugs.map((s) => [s, 0]));
  }
}

const CATEGORY_SLUGS = [
  'html-basic',
  'css-basic',
  'javascript-basic',
  'react-basic',
  'vue-basic',
  'nodejs-basic',
  'nextjs',
  'aws-basic',
  'git-basic',
  'nginx-basic',
  'ts-general',
  'security-general',
  'sql-basic',
  'cs-basic',
  'docker',
  'linux',
] as const;

const categoryIconMap: Record<string, LucideIcon> = {
  'html-basic': FileCode2,
  'css-basic': Paintbrush,
  'javascript-basic': Braces,
  'react-basic': Atom,
  'vue-basic': Code2,
  'nodejs-basic': Globe,
  nextjs: Globe,
  'git-basic': GitBranch,
  'aws-basic': Cloud,
  'nginx-basic': Server,
  'ts-general': FileType,
  'security-general': Shield,
  'sql-basic': Database,
  'cs-basic': Cpu,
  docker: Container,
  linux: Terminal,
};

interface CategoryDef {
  slug: string;
  name: string;
  color: string;
  hoverColor: string;
  bgColor: string;
  badgeBg: string;
  badgeText: string;
  description: string;
  topics: string[];
}

const CATEGORIES: CategoryDef[] = [
  {
    slug: 'html-basic',
    name: 'HTML',
    color: 'text-orange-600 dark:text-orange-400',
    hoverColor: 'bg-orange-500 hover:bg-orange-600',
    bgColor: 'bg-orange-50 dark:bg-orange-500/10',
    badgeBg: 'bg-orange-100 dark:bg-orange-500/20',
    badgeText: 'text-orange-700 dark:text-orange-300',
    description: 'ウェブページの構造を作るための言語。タグや属性の使い方を学びます。',
    topics: ['基本構文', 'タグ・属性・要素'],
  },
  {
    slug: 'css-basic',
    name: 'CSS',
    color: 'text-blue-600 dark:text-blue-400',
    hoverColor: 'bg-blue-500 hover:bg-blue-600',
    bgColor: 'bg-blue-50 dark:bg-blue-500/10',
    badgeBg: 'bg-blue-100 dark:bg-blue-500/20',
    badgeText: 'text-blue-700 dark:text-blue-300',
    description: 'デザインを制御するCSSの基礎から、Flexbox・Grid・レスポンシブまで。',
    topics: ['セレクタ・プロパティ', 'Flexbox / Grid', 'レスポンシブ'],
  },
  {
    slug: 'javascript-basic',
    name: 'JavaScript',
    color: 'text-amber-600 dark:text-amber-400',
    hoverColor: 'bg-amber-500 hover:bg-amber-600',
    bgColor: 'bg-amber-50 dark:bg-amber-500/10',
    badgeBg: 'bg-amber-100 dark:bg-amber-500/20',
    badgeText: 'text-amber-700 dark:text-amber-300',
    description: '基本文法から非同期処理、DOM操作、ES6+の新機能まで幅広くカバー。',
    topics: ['変数・関数', 'Promise / async', 'DOM操作'],
  },
  {
    slug: 'react-basic',
    name: 'React',
    color: 'text-cyan-600 dark:text-cyan-400',
    hoverColor: 'bg-cyan-500 hover:bg-cyan-600',
    bgColor: 'bg-cyan-50 dark:bg-cyan-500/10',
    badgeBg: 'bg-cyan-100 dark:bg-cyan-500/20',
    badgeText: 'text-cyan-700 dark:text-cyan-300',
    description: 'コンポーネント設計、Hooks、状態管理など実践的な問題で理解を深められます。',
    topics: ['コンポーネント・Props', 'Hooks', '状態管理'],
  },
  {
    slug: 'vue-basic',
    name: 'Vue.js',
    color: 'text-emerald-600 dark:text-emerald-400',
    hoverColor: 'bg-emerald-500 hover:bg-emerald-600',
    bgColor: 'bg-emerald-50 dark:bg-emerald-500/10',
    badgeBg: 'bg-emerald-100 dark:bg-emerald-500/20',
    badgeText: 'text-emerald-700 dark:text-emerald-300',
    description: 'Vue 2/3の基本概念からComposition API、ディレクティブまで。',
    topics: ['ディレクティブ', 'Composition API', 'Pinia / Router'],
  },
  {
    slug: 'nodejs-basic',
    name: 'Node.js',
    color: 'text-green-600 dark:text-green-400',
    hoverColor: 'bg-green-500 hover:bg-green-600',
    bgColor: 'bg-green-50 dark:bg-green-500/10',
    badgeBg: 'bg-green-100 dark:bg-green-500/20',
    badgeText: 'text-green-700 dark:text-green-300',
    description: 'Express.jsでのAPI開発やモジュールシステムなど、バックエンドの基礎。',
    topics: ['基本・モジュール', 'Express.js', '非同期処理'],
  },
  {
    slug: 'nextjs',
    name: 'Next.js',
    color: 'text-slate-700 dark:text-slate-300',
    hoverColor: 'bg-slate-700 hover:bg-slate-800',
    bgColor: 'bg-slate-50 dark:bg-slate-500/10',
    badgeBg: 'bg-slate-100 dark:bg-slate-500/20',
    badgeText: 'text-slate-700 dark:text-slate-300',
    description:
      'App Router・Server Components・エラー解決など、Next.jsの実践的なトピックをカバー。',
    topics: ['App Router', 'Server Components', 'エラー解決'],
  },
  {
    slug: 'git-basic',
    name: 'Git',
    color: 'text-rose-600 dark:text-rose-400',
    hoverColor: 'bg-rose-600 hover:bg-rose-700',
    bgColor: 'bg-rose-50 dark:bg-rose-600/10',
    badgeBg: 'bg-rose-100 dark:bg-rose-600/20',
    badgeText: 'text-rose-700 dark:text-rose-300',
    description: '基本コマンドから現場で頻発するエラーの解決方法まで網羅。',
    topics: ['基本コマンド', 'ブランチ・マージ', 'エラー解決'],
  },
  {
    slug: 'aws-basic',
    name: 'AWS',
    color: 'text-amber-700 dark:text-amber-400',
    hoverColor: 'bg-amber-600 hover:bg-amber-700',
    bgColor: 'bg-amber-50 dark:bg-amber-600/10',
    badgeBg: 'bg-amber-100 dark:bg-amber-600/20',
    badgeText: 'text-amber-800 dark:text-amber-300',
    description: 'EC2、S3、Lambda、RDSなど代表的なサービスを問題形式で学べます。',
    topics: ['EC2 / S3 / VPC', 'Lambda / API GW', 'RDS / CloudFront'],
  },
  {
    slug: 'nginx-basic',
    name: 'Nginx',
    color: 'text-teal-600 dark:text-teal-400',
    hoverColor: 'bg-teal-500 hover:bg-teal-600',
    bgColor: 'bg-teal-50 dark:bg-teal-500/10',
    badgeBg: 'bg-teal-100 dark:bg-teal-500/20',
    badgeText: 'text-teal-700 dark:text-teal-300',
    description: 'リバースプロキシや静的ファイル配信、HTTPS対応など実務に直結する知識。',
    topics: ['location / server', 'リバースプロキシ', 'SSL / キャッシュ'],
  },
  {
    slug: 'ts-general',
    name: 'TypeScript',
    color: 'text-indigo-600 dark:text-indigo-400',
    hoverColor: 'bg-indigo-500 hover:bg-indigo-600',
    bgColor: 'bg-indigo-50 dark:bg-indigo-500/10',
    badgeBg: 'bg-indigo-100 dark:bg-indigo-500/20',
    badgeText: 'text-indigo-700 dark:text-indigo-300',
    description:
      '基本文法・型システム・Utility Typesからよくあるコンパイルエラーまで幅広くカバー。',
    topics: ['型システム・ジェネリクス', 'Utility Types', 'コンパイルエラー'],
  },
  {
    slug: 'security-general',
    name: 'セキュリティ',
    color: 'text-red-600 dark:text-red-400',
    hoverColor: 'bg-red-500 hover:bg-red-600',
    bgColor: 'bg-red-50 dark:bg-red-500/10',
    badgeBg: 'bg-red-100 dark:bg-red-500/20',
    badgeText: 'text-red-700 dark:text-red-300',
    description: 'XSS・CSRF・SQLインジェクションなどWebセキュリティの基礎知識を問題形式で学習。',
    topics: ['XSS / CSRF', '暗号化・認証', 'ネットワーク'],
  },
  {
    slug: 'sql-basic',
    name: 'SQL',
    color: 'text-fuchsia-600 dark:text-fuchsia-400',
    hoverColor: 'bg-fuchsia-500 hover:bg-fuchsia-600',
    bgColor: 'bg-fuchsia-50 dark:bg-fuchsia-500/10',
    badgeBg: 'bg-fuchsia-100 dark:bg-fuchsia-500/20',
    badgeText: 'text-fuchsia-700 dark:text-fuchsia-300',
    description: 'SELECT・JOIN・集計・トランザクションなど、データベース操作の基礎を学べます。',
    topics: ['SELECT / WHERE', 'JOIN・集計', '設計・トランザクション'],
  },
  {
    slug: 'cs-basic',
    name: 'CS基礎',
    color: 'text-purple-600 dark:text-purple-400',
    hoverColor: 'bg-purple-500 hover:bg-purple-600',
    bgColor: 'bg-purple-50 dark:bg-purple-500/10',
    badgeBg: 'bg-purple-100 dark:bg-purple-500/20',
    badgeText: 'text-purple-700 dark:text-purple-300',
    description: 'データ構造・アルゴリズム・計算量など、コンピュータサイエンスの基礎を網羅。',
    topics: ['データ構造', 'アルゴリズム', '計算量・エラー'],
  },
  {
    slug: 'docker',
    name: 'Docker',
    color: 'text-sky-600 dark:text-sky-400',
    hoverColor: 'bg-sky-500 hover:bg-sky-600',
    bgColor: 'bg-sky-50 dark:bg-sky-500/10',
    badgeBg: 'bg-sky-100 dark:bg-sky-500/20',
    badgeText: 'text-sky-700 dark:text-sky-300',
    description:
      'コンテナ仮想化のDocker。Dockerfile・docker compose・ボリューム管理などを問題形式で習得。',
    topics: ['イメージ・コンテナ', 'Dockerfile', 'docker compose'],
  },
  {
    slug: 'linux',
    name: 'Linux',
    color: 'text-lime-600 dark:text-lime-400',
    hoverColor: 'bg-lime-500 hover:bg-lime-600',
    bgColor: 'bg-lime-50 dark:bg-lime-500/10',
    badgeBg: 'bg-lime-100 dark:bg-lime-500/20',
    badgeText: 'text-lime-700 dark:text-lime-300',
    description:
      'コマンド操作・パーミッション・プロセス管理・ネットワークなど、実務で頻出するLinux基礎知識。',
    topics: ['コマンド操作', 'パーミッション', 'プロセス管理'],
  },
];

const NEWS: { date: string; text: string; link?: string; images?: string[] }[] = [
  {
    date: '2026/12/30',
    text: 'トップページに「企業テックブログの新着」を追加しました。企業のテックブログに公開された記事を自動で集めて紹介します。「もっと見る」から、直近1週間の記事を日付ごとに読めます',
    link: '/tech-blogs',
    images: ['/images/search_woman_color.png'],
  },
  {
    date: '2026/11/07',
    text: '教科書「WSL入門 — WindowsでLinux開発環境を作る」を公開しました。WSL1とWSL2の違い、インストール、ファイルの置き場所、VS Code・Git・Node.js・Dockerとの組み合わせ、ネットワーク、設定ファイル、トラブル対処を扱う全11章とチートシートです',
    link: '/books/wsl',
    images: ['/images/books/cover-wsl.svg'],
  },
  {
    date: '2026/11/03',
    text: '教科書「Vim入門 — VS Codeユーザーがターミナルで困らないための基本操作」を公開しました。終了、モード、カーソル移動、編集、Git・SSHでの対処、Neovim・LazyVimの導入を扱う全13章と、Vim・Neovim・tmuxのチートシート3付録です',
    link: '/books/vim',
    images: ['/images/books/cover-vim.svg'],
  },
  {
    date: '2026/11/01',
    text: '教科書「AWS SAA-C03 合格と実務のためのAWS入門」に、実務補足「CodeBuildとは？」を追加しました。buildspec.ymlの読み方、CodePipeline・CodeDeployとの役割分担、GitHub Actionsとの連携、エラーの切り分けを解説しています',
    link: '/books/github-actions/aws-codebuild',
    images: ['/images/surprise_pc_woman_color.png'],
  },
  {
    date: '2026/10/24',
    text: '教科書の解説にショート動画が入りました。バブルソートの動き（94秒）は「コーディングテスト突破ドリル」のソートと二分探索の章と「コンピュータサイエンスの基礎」のアルゴリズムの章に、Cookieが生まれた理由（85秒）は「HTTP & Web API入門」のヘッダーとCookieの章に載せています',
    link: '/books/coding-test/08-sort-and-binary-search',
    images: ['/images/news/short-bubble-sort.jpg', '/images/news/short-cookie.jpg'],
  },
  {
    date: '2026/10/07',
    text: '教科書に音声解説を追加しました。まずは「React入門」のuseEffectの章で、章の要点をずんだもん（VOICEVOX）の音声で聞けます。タブを切り替えても、スマートフォンの画面をロックしても再生が続きます',
    link: '/books/react-learning/06-use-effect',
    images: ['/images/books/voicevox-link-bg.png'],
  },
  {
    date: '2026/09/22',
    text: '教科書「MUI実践ガイド — Reactコンポーネントライブラリを使いこなす」を公開しました。sxによるスタイリング、テーマ設計、slotProps、ダークモード、Next.js App Router統合、Tailwind CSSとの共存まで全13章です。破壊的変更の多いv9を前提に、型定義と公式ドキュメントで裏を取った内容だけを載せています',
    link: '/books/mui',
    images: ['/images/books/cover-mui.svg'],
  },
  {
    date: '2026/08/30',
    text: '教科書「MySQL入門 — 接続・InnoDB・コネクションプールを実務目線で」を公開しました。MySQLがサーバーであること、SHOW PROCESSLISTでの接続確認、mysql2のコネクションプールまで、まず3章を公開し順次追加していきます',
    link: '/books/mysql',
    images: ['/images/books/cover-mysql.svg'],
  },
  {
    date: '2026/08/25',
    text: '教科書「Zod入門 — TypeScriptで実行時の入力検証を型と一緒に書く」を公開しました。基本スキーマ、parseとsafeParseの違い、空文字やnullを通すかどうかの早見表、オブジェクトの検証まで、順次章を追加中です',
    link: '/books/zod',
    images: ['/images/books/cover-zod.svg'],
  },
  {
    date: '2026/08/24',
    text: '教科書「AIエージェント開発の実務 — 原則と手札を分けて覚える」を公開しました。実行環境・権限設計・コンテキスト設計・検証ループ・チーム導入まで全20章です',
    link: '/books/ai-agent-development',
    images: ['/images/books/cover-ai-agent-development.svg'],
  },
  {
    date: '2026/08/20',
    text: '教科書「C#入門 — .NETで動く言語の基礎」を公開しました。型・クラス・インターフェースからLINQ・null安全・非同期処理まで全14章です',
    link: '/books/csharp',
    images: ['/images/books/cover-csharp.svg'],
  },
  {
    date: '2026/07/18',
    text: '教科書「AZ-900 合格とクラウドの基礎がわかるAzure入門」を公開しました。クラウドの概念からEntra ID・RBACまで順次章を追加中です',
    link: '/books/azure-az-900',
    images: ['/images/books/cover-azure-az-900.svg'],
  },
  {
    date: '2026/07/16',
    text: '復習機能を強化しました。苦手な問題をまとめて解き直せる復習ページとヘッダーからの復習リンクを追加しています',
    link: '/quiz/review',
    images: ['/images/deskwork_check_woman_color.png'],
  },
  {
    date: '2026/06/29',
    text: 'クイズのブックマーク機能を追加しました。気になる問題を保存して復習できます',
    link: '/quiz/bookmarks',
    images: ['/images/phone_check.png'],
  },
  {
    date: '2026/06/26',
    text: '教科書コンテンツを全面リニューアルしました。図解や解説をより分かりやすく改善しています',
    link: '/books',
    images: ['/images/readingbook_woman_color.png'],
  },
  {
    date: '2026/05/26',
    text: '教科書「システム設計をちゃんと理解する」を公開しました',
    link: '/books/system-design',
    images: ['/images/planning_suit_man_color.png'],
  },
  {
    date: '2026/05/25',
    text: '教科書「JavaScriptをちゃんと理解する」を公開しました',
    link: '/books/javascript',
    images: ['/images/books/cover-javascript.svg'],
  },
  {
    date: '2026/04/29',
    text: 'SQLクイズを公開しました',
    link: '/quiz/sql-basic',
    images: ['/images/marubatsu.png'],
  },
  {
    date: '2026/04/21',
    text: '教科書「コンピュータサイエンスの基礎」を公開しました',
    link: '/books/cs-basics',
    images: ['/images/idea_drawing_woman.png'],
  },
  {
    date: '2026/04/18',
    text: '教科書「Gitをちゃんと使う」「Next.jsを動かして学ぶ」を公開しました',
    link: '/books',
    images: ['/images/books/cover-git-basic.svg', '/images/books/cover-next-js.svg'],
  },
  {
    date: '2026/04/05',
    text: 'Linuxクイズを公開しました',
    images: ['/images/marubatsu.png'],
  },
  {
    date: '2026/04/04',
    text: 'サブスクリプション機能を準備中です。正式リリースまでもうしばらくお待ちください。',
    link: '/payment',
    images: ['/images/plan_selection_man_color.png'],
  },
  {
    date: '2026/04/01',
    text: 'Next.js・Dockerクイズを公開しました',
    images: ['/images/books/cover-next-js.svg', '/images/books/cover-docker.svg'],
  },
  {
    date: '2026/03/01',
    text: 'TypeScript・セキュリティ・CS基礎クイズを公開しました',
    images: ['/images/books/cover-typescript.svg'],
  },
  {
    date: '2026/02/28',
    text: 'Google認証を導入しました、サイトの利用をより便利に安心して行えます',
    images: ['/images/oksign_man_color.png'],
  },
  {
    date: '2026/02/25',
    text: '腕試しテスト機能を公開しました',
    images: ['/images/toppa_suit_woman_color.png'],
  },
  {
    date: '2026/02/21',
    text: '学習記録・プロフィール機能を公開しました',
    images: ['/images/stepup_suit_man_color-1.png'],
  },
  {
    date: '2026/02/18',
    text: '解答履歴機能を公開しました',
    images: ['/images/search_woman_color.png'],
  },
  {
    date: '2026/02/15',
    text: 'AWS、Git、Nginxクイズを公開しました',
    images: ['/images/books/cover-aws-saa-c03.svg', '/images/books/cover-git-basic.svg'],
  },
  {
    date: '2026/02/14',
    text: 'Vue、Node.jsクイズを公開しました',
    images: ['/images/books/cover-node-js.svg'],
  },
  {
    date: '2026/02/08',
    text: 'HTML、CSS、JavaScript、Reactクイズを公開しました',
    images: ['/images/books/cover-html-basics.svg', '/images/books/cover-css-basics.svg'],
  },
  {
    date: '2026/02/08',
    text: 'ウェブエンジニア問題集を開設しました',
    images: ['/images/site-mark.svg'],
  },
];

// タイトル・descriptionはルートlayoutを継承する。ここではトップ固有の
// canonical（末尾スラッシュ有無やクエリ付きURLの重複を防ぐ）だけを足す。
export const metadata: Metadata = {
  alternates: { canonical: '/' },
};

// サイト全体を表す構造化データ。sitelinks検索ボックスの対象はトップページのHTMLなので、
// SearchActionは /search ではなくここに置く必要がある。
const SITE_JSON_LD = [
  {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'ウェブエンジニア問題集',
    alternateName: 'Web Engineer Quiz',
    url: SITE_URL,
    inLanguage: 'ja',
    description: 'HTML・CSS・JavaScript・React・Node.jsを4択クイズと教科書で学べる無料学習サイト。',
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${SITE_URL}/search?q={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  },
  {
    '@context': 'https://schema.org',
    '@type': 'EducationalOrganization',
    name: 'ウェブエンジニア問題集',
    url: SITE_URL,
    logo: `${SITE_URL}/images/site-mark.svg`,
    sameAs: [
      'https://x.com/web_eng_quiz',
      'https://www.youtube.com/@weeklyprogrammingjp',
    ],
  },
];

export default async function Home() {
  // 外部RSSの応答でトップページを待たせないよう、手元にある記事だけを使う
  const techBlogArticles = getCachedTechBlogArticles();
  const counts = await getQuizCountsBySlugs([...CATEGORY_SLUGS]);
  const now = new Date().getTime();
  const totalCount = Object.values(counts).reduce((sum, c) => sum + c, 0);
  const bookList = getAllBooks();
  const today = getTodayInTokyo();
  return (
    <div className="bg-cream text-ink">
      {SITE_JSON_LD.map((ld) => (
        <script
          key={ld['@type']}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(ld) }}
        />
      ))}
      {/* ヒーロー */}
      <section className="relative min-h-[calc(100svh-12rem)] overflow-hidden bg-cream px-4 py-4 md:min-h-[calc(100svh-14rem)] md:px-6 md:py-6">
        <Image
          src="/images/top-hero-editorial.png"
          alt=""
          fill
          priority
          sizes="100vw"
          className="absolute inset-0 h-full w-full object-cover object-[78%_center] md:object-[62%_28%]"
        />
        <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(255,250,244,0.98)_0%,rgba(255,250,244,0.9)_46%,rgba(255,250,244,0.52)_72%,rgba(255,250,244,0.12)_100%)] md:bg-[linear-gradient(90deg,rgba(255,250,244,0.98)_0%,rgba(255,250,244,0.92)_28%,rgba(255,250,244,0.46)_54%,rgba(255,250,244,0.1)_100%)]" />
        <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-cream to-transparent" />
        <div className="pointer-events-none absolute -left-7 top-[18%] hidden rotate-[-8deg] text-[7rem] font-black leading-none text-brand-blue/10 md:block">
          QUIZ
        </div>
        <div className="pointer-events-none absolute bottom-20 right-4 hidden rotate-90 text-4xl font-black tracking-[0.28em] text-white/70 [text-shadow:0_1px_20px_rgba(47,48,47,0.25)] lg:block">
          BOOK / CODE
        </div>

        <div className="relative mx-auto flex min-h-[calc(100svh-14rem)] max-w-6xl items-center md:min-h-[calc(100svh-16rem)]">
          <div className="w-full max-w-[34rem] pt-2">
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-brand-red/25 bg-white/80 px-3 py-1 text-[10px] font-extrabold tracking-[0.14em] text-brand-red-deep shadow-[0_10px_30px_rgba(47,48,47,0.08)] sm:text-xs">
              <span className="size-2 rounded-full bg-brand-lime" />
              1問30秒から、理解を更新する
            </p>
            <h1 className="max-w-[11em] font-display text-[2.15rem] font-black leading-[1.04] tracking-normal text-ink sm:text-[2.8rem] md:text-[3.6rem]">
              ウェブ
              <span className="block text-brand-blue">エンジニア</span>
              <span className="block">問題集</span>
            </h1>
            <p className="mt-3 w-fit -rotate-1 bg-brand-red px-3 py-1.5 text-base font-black leading-tight text-white shadow-[8px_8px_0_var(--color-brand-lime)] sm:mt-4 sm:px-4 sm:text-xl">
              解ける。気づく。身につく。
            </p>
            <p className="mt-4 max-w-xl text-sm font-medium leading-7 text-ink-body [&]:decoration-clone sm:text-base sm:leading-8">
              <span className="[background:linear-gradient(to_top,rgba(255,255,255,0.75)_40%,transparent_40%)] [box-decoration-break:clone]">
                HTML、CSS、JavaScript、React、Next.jsまで。クイズで苦手に気づき、教科書ですぐ学び直せる無料学習サイトです。
              </span>
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2 sm:mt-5 sm:gap-3">
              <Button
                size="default"
                className="h-8 rounded-full bg-brand-blue px-5 text-sm font-black tracking-[0.08em] shadow-[0_12px_28px_rgba(9,103,201,0.24)] hover:bg-brand-blue-deep sm:h-11 sm:px-7 sm:text-base"
                asChild
              >
                <Link href="#categories" className="inline-flex items-center gap-1.5 sm:gap-2">
                  クイズを選ぶ
                  <ArrowRight className="size-3.5 sm:size-4" />
                </Link>
              </Button>
              <Button
                variant="outline"
                size="default"
                className="h-8 rounded-full border-ink/20 bg-white/85 px-5 text-sm font-black tracking-[0.08em] text-ink shadow-[0_12px_28px_rgba(47,48,47,0.08)] hover:bg-white sm:h-11 sm:px-7 sm:text-base"
                asChild
              >
                <Link href="/books">教科書を読む</Link>
              </Button>
            </div>
            {/* 問題数は取得できたときだけ出す。取得失敗時に固定値を出すと障害に気づけないため。 */}
            <div
              className={`mt-4 grid max-w-sm ${totalCount > 0 ? 'grid-cols-3' : 'grid-cols-2'} rounded-[0.2rem] border border-white/80 bg-white/90 px-3 py-1.5 shadow-[0_18px_50px_rgba(47,48,47,0.12)] backdrop-blur sm:mt-5`}
            >
              <div className="text-center">
                <p className="text-2xl font-black leading-none text-brand-red sm:text-3xl">16</p>
                <p className="mt-0.5 text-[10px] font-bold tracking-[0.08em] text-ink-body">
                  カテゴリ
                </p>
              </div>
              {totalCount > 0 && (
                <div className="border-l border-ink/10 text-center">
                  <p className="text-2xl font-black leading-none text-ink sm:text-3xl">
                    {totalCount}
                    <span className="text-sm font-bold text-ink-muted">+</span>
                  </p>
                  <p className="mt-0.5 text-[10px] font-bold tracking-[0.08em] text-ink-body">問</p>
                </div>
              )}
              <div className="border-l border-ink/10 text-center">
                <p className="text-2xl font-black leading-none text-brand-blue sm:text-3xl">0円</p>
                <p className="mt-0.5 text-[10px] font-bold tracking-[0.08em] text-ink-body">
                  すべて無料
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="bg-[linear-gradient(180deg,var(--color-cream)_0%,#ffffff_36%,var(--color-cream)_100%)]">
        <div className="mx-auto max-w-6xl px-4 pt-4 md:pt-8">
          {/* 特徴 */}
          <section className="mb-10 pt-2 md:mb-20 md:pt-4">
            <SectionHeading
              variant="frame"
              className="mb-4 sm:mb-7"
              icon={<Sparkles className="size-5 text-brand-red" />}
            >
              このサイトの特徴
            </SectionHeading>
            <div className="grid grid-cols-2 gap-2 sm:gap-x-5 sm:gap-y-5 md:grid-cols-4">
              {[
                {
                  icon: BadgeCheck,
                  color: 'text-brand-blue',
                  title: '無料で利用可能',
                  desc: '会員登録なしでもすぐに問題を解ける',
                },
                {
                  icon: Clock,
                  color: 'text-brand-red',
                  title: 'スキマ時間で学べる',
                  desc: '1問ずつ短時間で解答/解説確認できる設計',
                },
                {
                  icon: RotateCcw,
                  color: 'text-brand-blue',
                  title: '復習しやすい',
                  desc: '間違えた問題を繰り返し解き直せる、ブックマークしたり、教科書で詳細に学べる',
                },
                {
                  icon: TrendingUp,
                  color: 'text-brand-red',
                  title: '成長を実感',
                  desc: '正答率や学習日数をプロフィールで確認',
                },
              ].map((f) => (
                <div
                  key={f.title}
                  className="flex items-start gap-2 rounded-xl border border-ink/10 bg-white p-2.5 shadow-[8px_8px_0_rgba(215,255,56,0.28)] sm:gap-3 sm:p-4"
                >
                  <f.icon className={`mt-0.5 size-4 ${f.color} shrink-0 sm:size-5`} />
                  <div>
                    <p className="mb-0.5 text-xs font-bold text-ink sm:text-sm">{f.title}</p>
                    <p className="text-[11px] leading-relaxed text-ink-muted sm:text-xs">
                      {f.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 苦手がある人だけに出る復習導線 */}
          <ReviewPromptCard />

          {/* 学習カテゴリ */}
          <section id="categories" className="relative mb-10 scroll-mt-20 md:mb-20">
            <div className="mb-4 flex justify-center">
              <div className="relative inline-block rounded-full bg-brand-blue px-5 py-1.5 text-xs font-bold text-white shadow-[8px_8px_0_var(--color-brand-lime)] sm:text-sm">
                どのカテゴリから始める？
                <div className="absolute -bottom-1 left-1/2 size-2.5 -translate-x-1/2 rotate-45 bg-brand-blue" />
              </div>
            </div>
            <SectionHeading
              variant="frame"
              className="mb-8 md:mb-10"
              subtitle={
                totalCount > 0
                  ? `${CATEGORIES.length}カテゴリ・全${totalCount}問以上から挑戦しよう`
                  : `${CATEGORIES.length}カテゴリから挑戦しよう`
              }
            >
              クイズカテゴリ
            </SectionHeading>

            <div className="grid gap-2 sm:grid-cols-2 sm:gap-x-4 sm:gap-y-2">
              {CATEGORIES.map((cat, i) => {
                const count = counts[cat.slug] ?? 0;
                const num = String(i + 1).padStart(2, '0');
                const CatIcon = categoryIconMap[cat.slug] ?? FileCode2;
                return (
                  <Link
                    key={cat.slug}
                    href={`/quiz/${cat.slug}`}
                    className={`group relative flex items-start gap-3 overflow-hidden rounded-xl border border-white/75 ${cat.bgColor} px-3 py-3 shadow-[0_10px_28px_rgba(47,48,47,0.04)] transition-colors hover:border-ink/25 sm:gap-4 sm:px-4 sm:py-3.5`}
                  >
                    {/* 背景アイコン */}
                    <CatIcon
                      className={`pointer-events-none absolute right-[15%] top-1/2 size-14 -translate-y-1/2 rotate-[15deg] ${cat.color} opacity-[0.07] blur-[1px] sm:size-16`}
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />

                    <span
                      className={`shrink-0 text-2xl font-black leading-none sm:text-3xl ${cat.color} opacity-20`}
                    >
                      {num}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="mb-0.5 flex items-baseline gap-2">
                        <h3 className={`text-sm font-bold sm:text-base ${cat.color}`}>
                          {cat.name}
                        </h3>
                        {/* opacity を掛けると背景に溶けてコントラスト比が3:1を切るため、色そのままで出す */}
                        {count > 0 && (
                          <span className={`text-[11px] tabular-nums sm:text-xs ${cat.badgeText}`}>
                            {count}問
                          </span>
                        )}
                      </div>
                      <p className="line-clamp-1 text-[11px] leading-relaxed text-ink-muted sm:text-xs">
                        {cat.description}
                      </p>
                    </div>

                    <ArrowRight
                      className={`mt-1.5 size-4 shrink-0 ${cat.color} opacity-30 transition-transform group-hover:translate-x-0.5 group-hover:opacity-60`}
                    />
                  </Link>
                );
              })}
            </div>
          </section>
        </div>

        {/* 教科書 — 背景だけ全幅、中身は他セクションと同じ幅 */}
        <section id="books" className="mb-8 bg-brand-blue-wash/90 py-5 md:mb-16 md:py-12">
          <div className="mx-auto max-w-6xl px-4">
            <div className="mb-4 grid gap-2 sm:mb-8 sm:gap-4 md:grid-cols-[0.8fr_1fr] md:items-end">
              <SectionHeading
                variant="frame"
                center={false}
                subtitle="基礎から体系的に学べる技術書コンテンツ"
              >
                教科書
              </SectionHeading>
              <p className="text-xs leading-relaxed text-ink-muted sm:text-sm sm:leading-7">
                クイズで曖昧だったところは、教科書に戻って確認。迷ったときの次の一手がすぐ見つかります。
              </p>
            </div>
            <div className="mx-auto grid max-w-4xl grid-cols-3 gap-2 sm:gap-4">
              {bookList.slice(0, 9).map((book) => {
                const chapters = getChaptersByBook(book.bookSlug);
                return (
                  <BookCard
                    key={book.bookSlug}
                    bookSlug={book.bookSlug}
                    title={book.title}
                    description={book.description}
                    coverImage={book.coverImage}
                    chapterCount={chapters.length}
                    chapters={chapters.map((c) => ({
                      title: c.title,
                      order: c.order,
                      chapterLabel: c.chapterLabel,
                      chapterSlug: c.chapterSlug,
                    }))}
                    isNew={isNewBook(book, today)}
                    compact
                  />
                );
              })}
            </div>
            <div className="mt-6 text-center">
              <Button
                variant="outline"
                className="rounded-full border-brand-blue/25 bg-white px-6 font-bold text-brand-blue shadow-[0_10px_24px_rgba(9,103,201,0.08)]"
                size="sm"
                asChild
              >
                <Link
                  href="/books"
                  className="inline-flex items-center gap-1 text-xs font-semibold"
                >
                  すべての教科書を見る（全{bookList.length}冊）
                  <ChevronRight className="size-3.5" />
                </Link>
              </Button>
            </div>
          </div>
        </section>

        <div className="mx-auto max-w-6xl px-4 pb-8 md:pb-14">
          {/* 会員登録CTA */}
          <section className="mb-8 rounded-[1.5rem] border border-ink/15 bg-white/92 px-4 py-5 shadow-[0_24px_70px_rgba(47,48,47,0.08)] sm:rounded-[2rem] md:mb-16 md:px-10 md:py-8">
            <div className="mb-3 flex justify-center">
              <span className="inline-block rounded-full bg-brand-lime px-3 py-1 text-xs font-black tracking-[0.14em] text-ink">
                FREE
              </span>
            </div>
            <SectionHeading variant="frame" className="mb-2 sm:mb-3">
              無料で学習をもっと便利に
            </SectionHeading>
            <p className="mb-4 text-center text-xs text-ink-muted sm:mb-6 sm:text-sm">
              登録なしでも全問解けます。登録すると以下が使えます。
            </p>
            <div className="mx-auto mb-4 grid max-w-3xl grid-cols-2 gap-x-4 gap-y-2 sm:mb-6 sm:gap-x-8 sm:gap-y-3 lg:grid-cols-4">
              {[
                {
                  icon: Target,
                  color: 'text-green-600',
                  title: '正答率を記録',
                  desc: '成長を数字で実感',
                },
                {
                  icon: Flame,
                  color: 'text-orange-500',
                  title: '学習ストリーク',
                  desc: '毎日の習慣を可視化',
                },
                {
                  icon: TrendingUp,
                  color: 'text-blue-500',
                  title: 'カテゴリ別進捗',
                  desc: '得意・苦手が一目瞭然',
                },
                {
                  icon: UserCircle,
                  color: 'text-violet-500',
                  title: 'デバイス間同期',
                  desc: 'PC・スマホどちらでも',
                },
              ].map((f) => (
                <div key={f.title} className="flex items-start gap-1.5 sm:gap-2.5">
                  <f.icon className={`mt-0.5 size-3.5 ${f.color} shrink-0 sm:size-4`} />
                  <div>
                    <p className="text-xs font-bold text-ink sm:text-sm">{f.title}</p>
                    <p className="text-[11px] text-ink-muted sm:text-xs">{f.desc}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="text-center">
              <Button
                className="rounded-full bg-brand-red px-6 font-black shadow-[8px_8px_0_var(--color-brand-lime)] hover:bg-brand-red-deep sm:px-8"
                size="default"
                asChild
              >
                <Link
                  href="/login"
                  className="inline-flex items-center gap-1.5 text-sm font-bold sm:gap-2"
                >
                  無料で会員登録する
                  <ChevronRight className="size-3.5 sm:size-4" />
                </Link>
              </Button>
            </div>
          </section>

          {/* ランダムクイズ & チートシート CTA */}
          <section className="mb-8 grid gap-3 sm:grid-cols-2 sm:gap-4 md:mb-16">
            <Link
              href="/quiz/random"
              className="group relative isolate min-h-24 overflow-hidden rounded-lg border border-brand-blue/20 bg-brand-blue-tint shadow-[0_18px_45px_rgba(9,103,201,0.08)] transition hover:-translate-y-0.5 hover:shadow-[8px_8px_0_rgba(9,103,201,0.16)] sm:min-h-30 sm:rounded-[2rem]"
            >
              <span
                className="pointer-events-none absolute inset-0 -z-10 bg-no-repeat [background-position:right_bottom] [background-size:auto_82%] transition-transform duration-500 group-hover:scale-[1.015] sm:[background-size:auto_92%]"
                style={{
                  backgroundImage:
                    'url("/images/card-backgrounds/random-practice-card-bg-person-right.webp")',
                }}
                aria-hidden="true"
              />
              <span
                className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-r from-brand-blue-tint from-0% via-brand-blue-tint/95 via-48% to-brand-blue-tint/5 to-82%"
                aria-hidden="true"
              />
              <div className="flex min-h-28 max-w-[68%] flex-col items-start justify-center py-2 px-3 text-left sm:min-h-38 sm:max-w-[64%] sm:p-7">
                <h2 className="text-base font-extrabold text-ink sm:text-lg">腕試しテスト</h2>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-muted sm:text-sm">
                  ランダム出題で、今の実力をチェック
                </p>
                <span className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-full bg-brand-blue px-5 py-1 text-xs font-bold text-white transition-colors group-hover:bg-brand-blue-deep">
                  腕試しする
                  <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5 sm:size-4" />
                </span>
              </div>
            </Link>

            <Link
              href="/cheatsheets"
              className="group relative isolate min-h-24 overflow-hidden rounded-lg border border-brand-red/20 bg-brand-red-tint shadow-[0_18px_45px_rgba(255,98,77,0.08)] transition hover:-translate-y-0.5 hover:shadow-[8px_8px_0_rgba(255,98,77,0.16)] sm:min-h-30 sm:rounded-[2rem]"
            >
              <span
                className="pointer-events-none absolute inset-0 -z-10 bg-no-repeat [background-position:right_bottom] [background-size:auto_82%] transition-transform duration-500 group-hover:scale-[1.015] sm:[background-size:auto_92%]"
                style={{
                  backgroundImage:
                    'url("/images/card-backgrounds/textbook-card-bg-person-right.webp")',
                }}
                aria-hidden="true"
              />
              <span
                className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-r from-brand-red-tint from-0% via-brand-red-tint/95 via-48% to-brand-red-tint/5 to-82%"
                aria-hidden="true"
              />
              <div className="flex min-h-28 max-w-[68%] flex-col items-start justify-center py-2 px-3 text-left sm:min-h-38 sm:max-w-[64%] sm:p-7">
                <h2 className="text-base font-extrabold text-ink sm:text-lg">チートシート</h2>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-muted sm:text-sm">
                  構文やコマンドを、目的からすぐ引ける
                </p>
                <span className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-full bg-brand-red px-5 py-1 text-xs font-bold text-white transition-colors group-hover:bg-brand-red-deep">
                  早見表を見る
                  <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5 sm:size-4" />
                </span>
              </div>
            </Link>
          </section>

          {/* 学習のすすめ方 */}
          <section className="mb-10 md:mb-20">
            <div className="mb-3 flex justify-center">
              <div className="relative inline-block rounded-full bg-brand-red px-4 py-1.5 text-xs font-bold text-white shadow-[8px_8px_0_var(--color-brand-lime)] sm:text-sm">
                5ステップで効率的に！
                <div className="absolute -bottom-1 left-1/2 size-2.5 -translate-x-1/2 rotate-45 bg-brand-red" />
              </div>
            </div>
            <SectionHeading variant="frame" className="mb-6">
              学習のすすめ方
            </SectionHeading>
            {(() => {
              const steps = [
                {
                  step: 1,
                  title: 'まずはクイズに挑戦',
                  desc: 'スキマ時間に1問ずつ。会員登録なしですぐ始められます。',
                },
                {
                  step: 2,
                  title: '間違えた問題を復習',
                  desc: '解答履歴から間違えた問題をピックアップして解き直しましょう。',
                },
                {
                  step: 3,
                  title: '教科書で体系的に学ぶ',
                  desc: 'クイズで気になったテーマは教科書で基礎から順番に理解を深められます。',
                },
                {
                  step: 4,
                  title: 'プロフィールで確認',
                  desc: '会員登録すると正答率・連続学習日数・カテゴリ別進捗を確認できます。',
                },
                {
                  step: 5,
                  title: 'コードを書いて実践',
                  desc: '問題で学んだ知識を、実際にコードを書いて理解を深めましょう。',
                },
              ];
              return (
                <>
                  {/* Desktop: timeline */}
                  <div className="hidden sm:block relative">
                    <div className="absolute left-[10%] right-[10%] top-5 h-0.5 bg-ink/20" />
                    <div className="grid grid-cols-5 gap-4">
                      {steps.map((s) => (
                        <div key={s.step} className="flex flex-col items-center text-center">
                          <div className="relative z-10 mb-3 flex size-10 items-center justify-center rounded-full bg-brand-blue text-sm font-bold text-white ring-4 ring-white/80">
                            {String(s.step).padStart(2, '0')}
                          </div>
                          <p className="mb-0.5 text-sm font-bold text-ink">{s.title}</p>
                          <p className="text-xs leading-relaxed text-ink-muted">{s.desc}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                  {/* Mobile: vertical list */}
                  <div className="sm:hidden space-y-3">
                    {steps.map((s) => (
                      <div key={s.step} className="flex items-start gap-3">
                        <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-blue text-xs font-bold text-white">
                          {String(s.step).padStart(2, '0')}
                        </div>
                        <div>
                          <p className="mb-0.5 text-sm font-bold text-ink">{s.title}</p>
                          <p className="text-xs leading-relaxed text-ink-muted">{s.desc}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              );
            })()}
          </section>

          {/* 企業テックブログの新着 */}
          <TechBlogSection articles={techBlogArticles} now={now} />

          {/* お知らせ */}
          <section id="news" className="mb-8">
            <SectionHeading variant="frame" className="mb-6">
              お知らせ
            </SectionHeading>
            <div className="mx-auto max-w-2xl rounded-[2rem] border border-ink/10 bg-white/92 px-5 py-4 shadow-[0_24px_70px_rgba(47,48,47,0.08)]">
              <NewsList items={NEWS} today={today} />
              <div className="space-y-1 border-t border-ink/10 py-3">
                <span className="text-xs text-ink-muted">今後の予定</span>
                <p className="text-sm text-ink">間違っているコード2択クイズなどを順次追加予定</p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
