import type { Book, Chapter } from '#site/content';
import { getBookShortTitle } from '@/lib/book-seo';
import { isWithinOneMonth } from '@/lib/content-date';
import booksData from '../../.velite/books.json';
import chaptersData from '../../.velite/chapters.json';

const books = booksData as Book[];
const chapters = chaptersData as Chapter[];

/**
 * クイズカテゴリページで関連する教科書バナーを表示するために使用
 * 新しい本を追加した際はここにエントリを追加すること
 */
const categoryToBookMap: Record<string, string> = {
  nextjs: 'next-js',
  'react-basic': 'react-learning',
  'html-basic': 'html-basics',
  'javascript-basic': 'javascript',
  'nodejs-basic': 'node-js',
  'ts-general': 'typescript',
  'unit-testing': 'unit-testing',
  'git-basic': 'git-basic',
  'cs-basic': 'cs-basics',
  'css-basic': 'css-basics',
  'tailwind-css': 'tailwind-css',
  'aws-basic': 'aws-saa-c03',
  'sql-basic': 'sql-basics',
  docker: 'docker',
};

/** 書籍一覧の表示順（先頭が先に表示される） */
export const BOOK_ORDER = [
  'wsl',
  'mui',
  'mysql',
  'zod',
  'ai-agent-development',
  'csharp',
  'aws-saa-c03',
  'azure-az-900',
  'http-and-web-api',
  'sql-basics',
  'sqlite',
  'integration-and-e2e-testing',
  'system-design',
  'html-basics',
  'javascript',
  'node-js',
  'docker',
  'typescript',
  'react-learning',
  'css-basics',
  'tailwind-css',
  'unit-testing',
  'git-basic',
  'vim',
  'github-actions',
  'cs-basics',
  'coding-test',
  'next-js',
] as const;

/** 公開から1か月以内の書籍かを返す。 */
export function isNewBook(book: Pick<Book, 'publishedAt'>, today: string) {
  return isWithinOneMonth(book.publishedAt, today);
}

function sortBooks<T extends { bookSlug: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const ai = BOOK_ORDER.indexOf(a.bookSlug as (typeof BOOK_ORDER)[number]);
    const bi = BOOK_ORDER.indexOf(b.bookSlug as (typeof BOOK_ORDER)[number]);
    return (ai === -1 ? Infinity : ai) - (bi === -1 ? Infinity : bi);
  });
}

/**
 * クイズカテゴリに紐づく書籍を返す。
 * マッピングが存在しない場合は null を返す。
 * 使用箇所: src/app/quiz/[category]/page.tsx（関連教科書バナー）
 */
export function getBookForCategory(categorySlug: string) {
  const bookSlug = categoryToBookMap[categorySlug];
  if (!bookSlug) return null;
  return getBook(bookSlug) ?? null;
}

/** Velite が生成した全書籍データを表示順で返す。使用箇所: /books 一覧ページ・トップページ */
export function getAllBooks() {
  return sortBooks(books);
}

/** トップページに固定で出す書籍（この順で先頭から並ぶ） */
const PINNED_BOOK_SLUGS = ['aws-saa-c03', 'javascript', 'typescript', 'react-learning'];

/** 公開日が新しくてもトップページには出さない書籍 */
const HIDDEN_FROM_TOP_SLUGS = ['wsl'];

/** トップページ用の6冊。固定の4冊に、公開日が新しい2冊（同日なら BOOK_ORDER 順）を続ける。 */
export function getFeaturedBooks() {
  const allBooks = getAllBooks();
  const pinned = PINNED_BOOK_SLUGS.flatMap(
    (slug) => allBooks.find((book) => book.bookSlug === slug) ?? [],
  );
  const newest = allBooks
    .filter(
      (book) =>
        !PINNED_BOOK_SLUGS.includes(book.bookSlug) &&
        !HIDDEN_FROM_TOP_SLUGS.includes(book.bookSlug),
    )
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  return [...pinned, ...newest].slice(0, 6);
}

/**
 * ヘッダーの「教科書」メニューの分野分け。label はメニュー用の短い書名で、検索結果の題名には影響しない。
 * 新しい本を追加した際はここにエントリを追加すること（無い本は「その他」に出る）
 */
const BOOK_MENU_GROUPS: { label: string; books: Record<string, string> }[] = [
  {
    label: '言語',
    books: { javascript: 'JavaScript', typescript: 'TypeScript', csharp: 'C#' },
  },
  {
    label: 'フロントエンド',
    books: {
      'html-basics': 'HTML',
      'css-basics': 'CSS',
      'tailwind-css': 'Tailwind CSS',
      'react-learning': 'React',
      'next-js': 'Next.js',
      mui: 'MUI',
    },
  },
  {
    label: 'バックエンド',
    books: {
      'node-js': 'Node.js',
      fastify: 'Fastify',
      'http-and-web-api': 'HTTP & Web API',
      zod: 'Zod',
    },
  },
  {
    label: 'データベース',
    books: { 'sql-basics': 'DBスペシャリスト', mysql: 'MySQL', sqlite: 'SQLite' },
  },
  {
    label: 'クラウド・開発環境',
    books: {
      'aws-saa-c03': 'AWS SAA-C03',
      'azure-az-900': 'Azure AZ-900',
      docker: 'Docker',
      'git-basic': 'Git',
      'github-actions': 'GitHub Actions',
      vim: 'Vim',
      wsl: 'WSL',
    },
  },
  {
    label: '設計・テスト',
    books: {
      'system-design': 'システム設計',
      'unit-testing': 'ユニットテスト',
      'integration-and-e2e-testing': '結合テスト・E2E',
    },
  },
  {
    label: '基礎・AI',
    books: {
      'cs-basics': 'CS基礎',
      'coding-test': 'コーディングテスト',
      'ai-agent-development': 'AIエージェント開発',
    },
  },
];

export interface BookMenuGroup {
  label: string;
  books: { bookSlug: string; label: string }[];
}

/** ヘッダーの「教科書」メニュー用に、全書籍を分野ごとに返す。使用箇所: src/app/layout.tsx */
export function getBookMenuGroups(): BookMenuGroup[] {
  const groups = BOOK_MENU_GROUPS.map((group) => ({
    label: group.label,
    books: Object.entries(group.books)
      .filter(([bookSlug]) => getBook(bookSlug))
      .map(([bookSlug, label]) => ({ bookSlug, label })),
  }));
  const grouped = new Set(groups.flatMap((group) => group.books.map((book) => book.bookSlug)));
  const others = getAllBooks()
    .filter((book) => !grouped.has(book.bookSlug))
    .map((book) => ({
      bookSlug: book.bookSlug,
      label: getBookShortTitle(book.bookSlug, book.title),
    }));
  return [...groups, { label: 'その他', books: others }].filter((group) => group.books.length > 0);
}

/** bookSlug に一致する書籍を1件返す。見つからなければ undefined */
export function getBook(bookSlug: string) {
  return books.find((b) => b.bookSlug === bookSlug);
}

/**
 * 指定した書籍に属する全章を order 昇順で返す。
 * サイドバーの章リストや目次の生成に使用する。
 */
export function getChaptersByBook(bookSlug: string) {
  return chapters.filter((c) => c.bookSlug === bookSlug).sort((a, b) => a.order - b.order);
}

/**
 * 公開中のチートシート章を、書籍一覧と同じ順序で返す。
 * チートシート集約ページの更新日時をサイトマップへ反映するために使用する。
 */
export function getCheatsheetChapters() {
  const bookOrder = new Map<string, number>(
    BOOK_ORDER.map((bookSlug, index) => [bookSlug, index]),
  );

  return chapters
    .filter((chapter) => !chapter.draft && chapter.title.includes('チートシート'))
    .sort((a, b) => {
      const ai = bookOrder.get(a.bookSlug) ?? Infinity;
      const bi = bookOrder.get(b.bookSlug) ?? Infinity;
      return ai - bi || a.order - b.order;
    });
}

/** bookSlug + chapterSlug に一致する章を1件返す。見つからなければ undefined */
export function getChapter(bookSlug: string, chapterSlug: string) {
  return chapters.find((c) => c.bookSlug === bookSlug && c.chapterSlug === chapterSlug);
}

/**
 * 現在の章の前後にある章を返す。
 * 先頭の場合は prev が null、末尾の場合は next が null になる。
 * 使用箇所: 章ページ下部の「前の章へ / 次の章へ」ナビゲーション
 */
export function getAdjacentChapters(bookSlug: string, chapterSlug: string) {
  const bookChapters = getChaptersByBook(bookSlug);
  const currentIndex = bookChapters.findIndex((c) => c.chapterSlug === chapterSlug);

  return {
    prev: currentIndex > 0 ? bookChapters[currentIndex - 1] : null,
    next: currentIndex < bookChapters.length - 1 ? bookChapters[currentIndex + 1] : null,
  };
}
