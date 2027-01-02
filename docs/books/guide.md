# 教科書（Books）機能 仕様書 & コンテンツ作成ガイド

## 概要

クイズ（アウトプット）の前段となる「インプット」用の読み物コンテンツ機能。MDX ファイルでコンテンツを管理し、Velite でビルド時に型付きデータへ変換して Next.js の App Router で配信する。DB は使わず、すべてファイルベースで完結する。

> **参考イメージ**: Zenn Books / サバイバルTypeScript

---

## 技術スタック

| ライブラリ                       | 用途                                                          |
| -------------------------------- | ------------------------------------------------------------- |
| `velite` (dev)                   | MDX/YAML の処理、型生成、ビルド時コンテンツ変換               |
| `rehype-pretty-code` (dev)       | shiki ベースのシンタックスハイライト（テーマ: `github-dark`） |
| `rehype-slug` (dev)              | 見出し要素への ID 自動付与                                    |
| `rehype-autolink-headings` (dev) | 見出しへのアンカーリンク自動挿入                              |
| `@tailwindcss/typography` (dev)  | `prose` クラスによる本文の読みやすいスタイリング              |

---

## コンテンツの階層構造

```
content/
└── books/
    └── {bookSlug}/          ← 本ごとのディレクトリ
        ├── index.yaml       ← 本のメタデータ（title, description, publishedAt）
        ├── 01-xxx.mdx       ← 第1章
        ├── 02-xxx.mdx       ← 第2章
        └── ...
```

### 本のメタデータ（`index.yaml`）

```yaml
title: 'Next.jsからはじめよう'
description: 'Reactベースのフレームワーク...'
publishedAt: '2026-04-18' # 公開日。NEWバッジの自動判定に使用
coverImage: '/images/books/nextjs-cover.png' # 任意。設定すると一覧カード背景に表紙画像を表示
```

`bookSlug` はディレクトリ名から自動導出される（例: `content/books/nextjs/` → `bookSlug: "nextjs"`）。
`publishedAt` は `YYYY-MM-DD` 形式で指定する。公開日から1か月以内は、トップページと `/books` のカードにNEWバッジが自動表示される。
`coverImage` を省略した場合は、テーマごとのデフォルトアイコン背景を表示する。

一覧カードの表紙全面に、書名入りの画像を出すこともできる。700×1000pxのWebPを `public/images/books/book-cover-<bookSlug>.webp` に置き、`src/lib/book-theme.ts` のその本のテーマに `fullCover` を指定する。編集元のSVGは `docs/books/covers/` にある（フォントはmacOSのヒラギノ角ゴとMenlo）。チートシート一覧には、引き続き `coverImage` を使う。

#### 表紙に技術のロゴを使ってよいか

表紙に公式ロゴを載せてよいのは、配布元の規約で利用が認められている技術だけ。規約で禁止されている技術は、`public/images/books/cover-*.svg` のオリジナルイラストを使う。

- **使ってよい（`public/images/books/logos/` に配置済み）**: HTML5、CSS、JavaScript、TypeScript、Git、Tailwind CSS、C#、SQLite、Zod・MUI（規約はないが公式リポジトリがMITで配布）
- **使わない（規約で表紙・ロゴの使用が禁止、または書面許可が必要）**: Node.js、Fastify（OpenJS Foundationが本の表紙への使用を禁止）、Docker、MySQL、AWS、Azure、Playwright、React、Next.js・Vercel、GitHub・GitHub Actions
- **規約が見つからないので使わない**: Vim
- **条件付き・保留**: AtCoder（ガイドラインで利用可。ただしAtCoderへの一報が必要）、Vitest（VoidZeroは非商用利用のみ歓迎。広告のあるこのサイトが該当するか未確認）

ロゴを使うときは次を守る。

- 配布元のファイルを、色・形・縦横比を変えずにそのまま置く
- `src/app/about/page.tsx` の `LOGO_CREDITS` にクレジットと商標表記を追加する

### 章の MDX（`*.mdx`）

```yaml
---
title: 'Next.jsとは何か'
description: 'Next.jsの概要と...' # 任意
order: 1 # 章の並び順
chapterLabel: '第1章' # 任意。order と別の表示ラベルにしたい場合だけ指定
---
```

| フィールド    | 型     | 必須   | 説明                               |
| ------------- | ------ | ------ | ---------------------------------- |
| `title`       | string | はい   | 章のタイトル                       |
| `description` | string | いいえ | 章の概要（メタデータ・目次で使用） |
| `order`       | number | はい   | 表示順序（昇順ソート）             |
| `chapterLabel` | string | いいえ | 章番号の代わりに表示するラベル     |

ファイル名がそのまま `chapterSlug` になる（例: `01-introduction.mdx` → `chapterSlug: "01-introduction"`）。

---

## ビルドパイプライン

### 全体フロー

```mermaid
flowchart TB
    subgraph Content["コンテンツ層（content/）"]
        YAML["index.yaml\n（本のメタデータ）"]
        MDX["*.mdx\n（章の本文 + frontmatter）"]
    end

    subgraph Velite["Velite ビルド（velite.config.ts）"]
        PARSE["YAML / frontmatter\nパース + バリデーション"]
        COMPILE["MDX → JS 関数文字列\nにコンパイル"]
        REHYPE["rehype プラグイン適用\n・rehype-slug\n・rehype-pretty-code\n・rehype-autolink-headings"]
        TRANSFORM["transform\n・slug → bookSlug / chapterSlug 抽出"]
    end

    subgraph Output[".velite/（ビルド出力）"]
        DATA["index.js\n型付き books / chapters データ"]
        TYPES["index.d.ts\nTypeScript 型定義"]
    end

    subgraph App["Next.js App Router"]
        LIB["src/lib/books.ts\nデータ取得ヘルパー"]
        PAGE["[chapterSlug]/page.tsx\nServer Component（SSG）"]
        MDXC["src/components/mdx-content.tsx"]
        RUNTIME["react/jsx-runtime"]
    end

    subgraph Render["ブラウザ"]
        HTML["静的 HTML\n（コンテンツ埋め込み済み）"]
    end

    YAML --> PARSE
    MDX --> PARSE
    MDX --> COMPILE
    COMPILE --> REHYPE
    REHYPE --> TRANSFORM
    PARSE --> TRANSFORM
    TRANSFORM --> DATA
    TRANSFORM --> TYPES

    DATA -->|"import from #site/content"| LIB
    LIB -->|"getChapter()"| PAGE
    PAGE -->|"chapter.body（JS文字列）"| MDXC
    RUNTIME -->|"jsx, Fragment 等"| MDXC
    MDXC -->|"new Function → React Component"| PAGE
    PAGE -->|"generateStaticParams → SSG"| HTML
```

### MDXContent 内部の処理フロー

`src/components/mdx-content.tsx` が `chapter.body`（JS 文字列）を React コンポーネントに復元する流れ。

```mermaid
flowchart LR
    A["chapter.body\n（JS関数文字列）"] --> B["new Function(code)\n文字列 → 関数に変換"]
    B --> C["fn&#40;{ jsx, jsxs, Fragment }&#41;\nruntime を渡して実行"]
    C --> D[".default\nReact Component を取得"]
    D --> E["&lt;Component /&gt;\nJSX として描画"]
```

### Velite の統合方式

`next.config.ts` に `VeliteWebpackPlugin` を追加し、Next.js のビルドプロセスに Velite を統合している。開発時は `watch` モードで動作し、MDX の変更がホットリロードされる。

```
Webpack beforeCompile hook
  → velite.build({ watch: dev, clean: !dev })
    → content/ 配下の YAML / MDX を処理
      → .velite/ に型付きデータを出力
```

### 出力

Velite は `.velite/` ディレクトリに以下を生成する。

- `index.js` — books / chapters のデータ（コンパイル済み MDX コード含む）
- `index.d.ts` — TypeScript の型定義

`tsconfig.json` で `#site/content` → `.velite` のパスエイリアスを設定しており、アプリケーションコードからは以下のようにインポートする。

```ts
import { books, chapters } from '#site/content';
```

`.velite/` は `.gitignore` に追加済み。ビルドごとに再生成される。

### MDX → HTML の流れ

Velite の `s.mdx()` スキーマが MDX を JavaScript の関数本体文字列にコンパイルする。章ページでは `MDXContent` コンポーネント（`src/components/mdx-content.tsx`）がこの文字列を `new Function()` で評価し、React コンポーネントとしてレンダリングする。

rehype プラグインはこのコンパイル時に適用される。

- `rehype-slug` — `<h2>`, `<h3>` 等に `id` 属性を付与
- `rehype-pretty-code` — コードブロックを shiki でハイライト
- `rehype-autolink-headings` — 見出しテキストをアンカーリンクでラップ

---

## ルーティングとページ構成

| パス                              | ファイル                                          | 種別   | 説明                                    |
| --------------------------------- | ------------------------------------------------- | ------ | --------------------------------------- |
| `/books`                          | `src/app/books/page.tsx`                          | Static | 本の一覧ページ                          |
| `/books/{bookSlug}`               | `src/app/books/[bookSlug]/page.tsx`               | SSG    | 本のトップ（目次 + 読みはじめるボタン） |
| `/books/{bookSlug}/{chapterSlug}` | `src/app/books/[bookSlug]/[chapterSlug]/page.tsx` | SSG    | 章の本文                                |

`[bookSlug]/page.tsx` と `[chapterSlug]/page.tsx` には `generateStaticParams` を定義しており、ビルド時にすべてのパスを静的生成する。

### レイアウト

`src/app/books/[bookSlug]/layout.tsx` が `bookSlug` 配下のすべてのページにサイドバー付きレイアウトを提供する。

- **デスクトップ** (`lg` 以上) — 左カラムに `BookSidebarDesktop`（幅 256px、`sticky` 配置）
- **モバイル** (`lg` 未満) — 右下の FAB ボタンで `BookSidebarMobile`（shadcn `Sheet` によるドロワー）を開閉

サイドバーは現在のパスに基づいて該当する章をハイライトする（`usePathname` で判定）。

---

## ヘルパー関数

`src/lib/books.ts` に定義。

| 関数                                         | 戻り値                 | 説明                                  |
| -------------------------------------------- | ---------------------- | ------------------------------------- |
| `getAllBooks()`                              | `Book[]`               | 全書籍の一覧                          |
| `getBook(bookSlug)`                          | `Book \| undefined`    | スラッグで書籍を取得                  |
| `getChaptersByBook(bookSlug)`                | `Chapter[]`            | 書籍の全章を `order` 昇順で取得       |
| `getChapter(bookSlug, chapterSlug)`          | `Chapter \| undefined` | 特定の章を取得                        |
| `getAdjacentChapters(bookSlug, chapterSlug)` | `{ prev, next }`       | 前後の章を取得（先頭・末尾は `null`） |
| `getBookForCategory(categorySlug)`           | `Book \| null`         | クイズカテゴリに紐づく書籍を取得      |

---

## クイズカテゴリとの連携

`src/lib/books.ts` 内の `categoryToBookMap` で、クイズカテゴリのスラッグと書籍のスラッグを紐づけている。

```ts
const categoryToBookMap: Record<string, string> = {
  nextjs: 'nextjs',
  'react-basic': 'nextjs',
};
```

対応するエントリがある場合、クイズカテゴリページ（`src/app/quiz/[category]/page.tsx`）のランダムクイズ導線の上に、関連する教科書へのバナーリンクが自動表示される。

ヘッダーナビゲーション（`src/components/HeaderNav.tsx`）には「教科書」リンク（`/books`）を常時表示している。

---

## コンテンツ追加フロー

### 既存の本に章を追加する

該当する本のディレクトリに MDX ファイルを追加する。Velite はファイル名を直接 `chapterSlug` として使う。章の表示順はファイル名ではなく、frontmatter の `order` でソートされる。

既存章に差し込む場合、**既存ファイル名（= 既存URL）は変更しない**。SEO評価・外部リンク・サイト内リンクを維持するため。

一方で、**これから新しく作る章ファイルには、既存本・新規本を問わず原則として連番を付けない**。Velite はファイル名をそのまま URL の `chapterSlug` にするため、`08-route-handlers.mdx` のように番号を入れると、その番号が URL に残り続ける。章の並び順は frontmatter の `order` で管理し、ファイル名は `route-handlers.mdx` のような意味ベース slug にする。

```
content/books/next-js/route-handlers.mdx   ← 追加
```

```yaml
---
title: 'Route HandlersとAPI Route'
description: 'Next.js App RouterでAPIエンドポイントを作る方法を解説します。'
order: 8
---
```

上記の場合、URL は `/books/next-js/route-handlers` になる。

避ける例:

```
content/books/next-js/08-route-handlers.mdx
content/books/aws-saa-c03/01-iam-and-least-privilege.mdx
```

既存章が `08-loading-and-error.mdx` のような番号付きファイル名でも、新しく追加する章まで番号付きに合わせない。新規本を作る場合も同じで、最初から `01-...mdx`、`02-...mdx` のようにしない。番号はURLに残り続け、章の追加・差し込み・並べ替えに弱くなるため。

既存本へ章を差し込むときの方針:

- 既存ファイル名は変更しない
- 新規ファイル名は既存本・新規本を問わず `route-handlers.mdx` のような意味ベース slug にする
- 新規ファイル名に `01-`、`02-`、`08-` のような並び順の番号を入れない
- 並び順は `order` で調整する
- `order: 7.1` のような小数を使う場合、表示が不自然にならないよう `chapterLabel` を指定する
- 章末の「次の章」リンクや本文中の章番号表記だけ更新する
- 追加した章で新しい主要概念を扱ったなら、**本内検索サジェストを見直す**（次節）

### 章を追加したら検索サジェストを見直す

`src/app/books/_constants/searchSuggestions.ts` の `BOOK_SEARCH_SUGGESTIONS` は、**新しい本を追加したときだけ触るものではない。** 既存の本に章を追加した場合も、その章で新しく扱った主要概念がサジェストに無ければ追加してよい。むしろ追加した章は既存読者にとって最も見つけにくいため、サジェストは有効な導線になる。

判断基準はシンプルに、次の両方を満たす語だけを足す。

- **読者がその語で検索しに来ると想像できる** — API名・キーワード・エラー名・概念名など（例: `implements`、`safeParse`、`useCallback`）
- **その語を主題として扱う章が実在する** — 本文で一言触れただけの語は足さない

```ts
// 例: TypeScript本に「クラスとimplements」章を追加したとき
typescript: ['ユニオン型', 'ジェネリクス', '型ガード', 'Utility Types', 'tsconfig', 'implements'],
```

件数の目安は1冊あたり10〜15件。サイドバーは配列を全件描画する（`BookSidebar.tsx` に上限のスライスは無い）ため、増やしすぎると検索欄の下が長くなる。上限に達している本で新しい語を足したいときは、**古い語を1つ落として入れ替える**。

追加後は、対象の `/books/{bookSlug}` か章ページを開き、検索欄をフォーカスして候補に出ることを確認する。サジェストは検索そのものではないので、語を足しても本文がヒットしなければ意味がない。**その語で実際に本文がヒットすることまで確認する。**

### 関連トピックには詳細ページへのリンクを付ける

本文中で「関連している」「前章で扱った」「詳しくは別章で」と触れる場合は、読者がすぐ移動できるように該当章・該当本へのリンクを付ける。単に「前章」「後述」「関連ページ」と書くだけで終わらせない。

```mdx
良い例:
[Route Handlers](/books/next-js/route-handlers) で作ったAPIは、デプロイ先のランタイムにも影響されます。

避ける例:
前に説明したAPIは、デプロイ先のランタイムにも影響されます。
```

**章の並び順に依存する言い回し（「次の章では」「前章の」「3章で見たように」）は使わない。** 章タイトルへのリンクで書く。小数 `order` で章を差し込んだり並べ替えたりすると、「次の章」が別の章を指すようになり、文章が嘘になるため。リンクならorderが動いても壊れない。

外部サービスや最新仕様に依存する内容（Vercel、Cloudflare、Next.js公式仕様など）を扱う場合は、必要に応じて公式ドキュメントへの外部リンクも付ける。特にデプロイ、料金、ランタイム、対応機能、制限事項は変わりやすいため、本文中で断定しすぎず「公式で確認する」導線を残す。

### 他の本と重なる範囲は、章の冒頭で切り分けを宣言する

土台となる知識を別の本が扱っている場合、その説明を繰り返さず、**この本ならではのことだけ**を書く。各章の冒頭で土台の本の該当章へリンクし、扱う範囲を宣言する。

```mdx
`JOIN` や集計の書き方は、[データベーススペシャリスト試験の教科書の「問合せ」](/books/sql-basics/queries)で扱っています。この章では、**MySQLならではの書き方**だけに絞って扱います。
```

既存の切り分けの例:

| この本 | 土台を任せている本 | この本が扱うこと |
|---|---|---|
| `mysql` / `sqlite` | `sql-basics`（データベーススペシャリスト試験の教科書。問合せ・正規化・テーブル定義） | そのDB固有の構文・設定・運用 |
| `mui` | `react-learning`（Hooks・props）、`css-basics`、`tailwind-css` | MUI固有のAPI・`sx`・theme・slots・App Router統合 |

ただし、**土台の本にも他のどの本にも独立した章がない話題**は、重複ではなく穴埋めなので書いてよい（例: MySQL本の INSERT / UPDATE / DELETE / ALTER。`sql-basics` に独立章がないため、MySQL構文で書いた）。

### 外部公式ドキュメントへのリンク

MDN（developer.mozilla.org/ja）や各技術の公式ドキュメントへのリンクは、読者が一次情報へ進む導線として適宜入れる。ただし以下を守る。

- **本文の説明を完結させてから置く。** 「詳しくはMDNへ」で説明を省略しない。この教科書はMDN代替を目指すため（「メソッド・APIを解説するときは…」の節を参照）、リンクは深掘り用であって説明の代わりではない
- **置く場所は節末か章末。** 説明の途中に挟んで読者を離脱させない。章末にまとめる場合は「## 参考リンク」として2〜4本程度に絞る
- **リンク先は日本語版（`/ja/`）を優先。** 日本語版が無い・品質が低いページは英語版でよい。MDNの `/ja/` は未翻訳ページだと英語版へリダイレクトされるため、挿入後にURLの実在とリダイレクト有無を確認する
- **URLが安定しているページに張る。** MDNは安定しているが、フレームワーク公式（Next.js等）はドキュメント構成の変更が多いため、深い階層よりトップに近いページを選ぶ
- **存在しないURLを張らない。** AIがリンクを挿入する場合、もっともらしい架空のMDN URLを生成する事故が典型的に起きる。挿入した外部URLは全件、実際にアクセスして確認する
- 変わりやすい情報（料金・ランタイム・対応状況・制限事項）は従来どおり「公式で確認する」導線を必ず残す（前節を参照）

MDX内では通常のMarkdownリンクで書けばよい。外部リンクの `target="_blank"` や外部リンクアイコンの付与は、`src/components/mdx-content.tsx` の `a` 要素上書きで一律に処理する方針とし、MDX側では特別な記法を使わない。

### 章の目次（TOC）は自動生成される

各章の `h2` / `h3` 見出しは、Velite ビルド時（`velite.config.ts` の `extractToc`）に自動抽出され、章ページに目次として表示される。id は `rehype-slug` と同じ `github-slugger` で生成しているため、本文の見出し id と常に一致する。

- **デスクトップ（`xl` 以上）** — 本文右に追従表示（スクロールに応じた現在地ハイライト付き）
- **モバイル〜`lg`** — 章タイトル下の折りたたみボックス
- 見出しが3個未満の章では表示されない
- 手書きの「## 目次」セクションは自動目次から除外される

このため、**新規章では手書きの「## 目次」セクションは原則不要**。既存章に残っている手書き目次はそのままでよい（削除は別途の整理タスクで行う）。

他の章から特定セクションへリンクする場合など、見出しテキストの変更でリンクが壊れるのを防ぎたい箇所では、従来どおり見出し直前に明示的なアンカー（`<a id="..."></a>`）を置いてよい。自動目次は見出し自体の id にリンクするため、アンカーは章間リンクの安定化という補助用途に限られる。

#### ページ内リンクのフラグメントに日本語を使わない

**同じページの節へリンクするとき、`](#日本語の見出しid)` と書くとハイドレーションエラーになる。** 見出しの id は日本語のまま生成されるため、自動目次の内部リンクをそのまま真似して本文に書いてしまいやすいが、本文のMarkdownリンクで同じことをすると、サーバーが返したHTMLとクライアントの描画が食い違い、コンソールに `Hydration failed because the server rendered HTML didn't match the client` が出る。ページは表示されるので気づきにくい。

```mdx
誤: 配り方は[テーマを配る](#テーマを配る--themeproviderと入れ子)で扱います。
正: <a id="theme-provider"></a> を見出し直前に置き、[テーマを配る](#theme-provider) とリンクする
```

**ページ内リンクを書くときは、見出し直前にASCIIの明示アンカーを置き、そのidを指す。** 自動目次（右側や折りたたみのTOC）は内部実装なので日本語idのままで問題ない。手書きするリンクだけがこの制約を受ける。

検出方法は、章を開いてブラウザのコンソールを見るのが確実。MDX側からは次で探せる。

```bash
rg -n '\]\(#[^)]*[^\x00-\x7F]' content/books/
```

`rg`（ripgrep）が無い環境では GNU grep でも同じことができる。

```bash
grep -rnP '\]\(#[^)]*[^\x00-\x7F]' content/books/
```

**macOS標準の `/usr/bin/grep` は `-P` を受け付けない**（`invalid option -- P` になる）ので、そのときは `rg` を使う。どちらも該当が無ければ終了コード1で何も出力しない。

開発サーバー起動中であれば Velite の watch モードが検知してホットリロードされる。本番環境では再ビルド（`pnpm build`）が必要。

### 新しい本を追加する

`content/books/` 配下に新しいディレクトリを作り、`index.yaml` と最低1つの MDX ファイルを配置する。

```
content/books/typescript/
├── index.yaml
├── what-is-ts.mdx
└── basic-types.mdx
```

コード側の変更は不要。Velite が新しいディレクトリを自動で検出し、`/books/typescript` 以下のルートが生成される。

クイズカテゴリとの連携が必要であれば、`src/lib/books.ts` の `categoryToBookMap` にエントリを追加する。

新しい本では、サイドバーの本内検索で使う候補も `src/app/books/_constants/searchSuggestions.ts` に追加する。候補は章タイトルの言い換えではなく、読者が実際に検索しそうな主要キーワードに絞る。追加後は対象の本ページを開き、検索欄をフォーカスしたときに候補が表示されることを確認する。

### 利用可能なカスタム MDX コンポーネント

`src/components/mdx-content.tsx` の `sharedComponents` に登録されているコンポーネントは、すべての MDX ファイル内でそのまま使える。

#### `<Callout>`

補足・注意書きなどを目立たせるボックス。

| prop    | 型                                          | デフォルト          | 説明                                                              |
| ------- | ------------------------------------------- | ------------------- | ----------------------------------------------------------------- |
| `type`  | `'note' \| 'info' \| 'warning' \| 'column'` | `'note'`            | スタイルの種類                                                    |
| `title` | `string`                                    | type に応じた既定値 | ラベルテキスト（省略時は `NOTE` / `INFO` / `WARNING` / `COLUMN`） |

**type の使い分けガイド:**

| type      | 用途                                     | 使いどころの例                                                 |
| --------- | ---------------------------------------- | -------------------------------------------------------------- |
| `note`    | 補足知識・知っておくと便利な情報         | 「Tailwindも内部でCSS変数を使っています」                      |
| `info`    | 具体的なTips・ツールの操作方法           | 「Figmaで色をコピーするとHEX値が取得できます」                 |
| `warning` | ハマりやすい落とし穴・NG例・破壊的操作   | 「!importantの連鎖はCSSを管理不能にします」                    |
| `column`  | 本題から少し外れた背景知識・歴史・コラム | 「マージンの相殺はテキスト文書の段落のために生まれた仕様です」 |

```mdx
<Callout type="note">知っておくと便利な補足情報を書きます。</Callout>

<Callout type="info">具体的なツールの使い方や実務Tipsを書きます。</Callout>

<Callout type="warning">やりがちなミスや注意が必要な操作について書きます。</Callout>

<Callout type="column">本題からは逸れるが知っておくと面白い背景知識やコラムを書きます。</Callout>

<Callout type="info" title="準備中">
  title を指定するとラベルを自由に変えられます。執筆中コンテンツの通知などに。
</Callout>
```

#### `<MermaidDiagram>`

Mermaid 記法の図を描画する。

```mdx
<MermaidDiagram
  chart={`
flowchart LR
    A["作業"] -->|add| B["ステージング"]
    B -->|commit| C["リポジトリ"]
`}
/>
```

#### `<Figure>`

キャプション付きの画像を表示する。
画像は `public/images` にあるので、内容に合うものを選ぶ。文章ばかり続くときは意識的にイラストを入れる。多少内容に合っていなくてもよいので、**同じ画像ばかりに偏らないこと**。1章の中で同じイラストを2回以上使わない。本全体でも、特定の画像に集中しないよう意識してバリエーションを出す

| prop       | 型       | 必須   | 説明                    |
| ---------- | -------- | ------ | ----------------------- |
| `src`      | `string` | はい   | 画像パス                |
| `alt`      | `string` | いいえ | alt テキスト            |
| `maxWidth` | `string` | いいえ | 最大幅（例: `"400px"`） |
| `caption`  | `string` | いいえ | キャプションテキスト    |

```mdx
<Figure src="/images/example.png" alt="例の図" caption="図1: アーキテクチャ概要" maxWidth="600px" />
```

#### `<SpeechBubble>`

キャラクター画像付きの吹き出し。会話形式で初心者の疑問や補足を挟みたいときに使う。`<Callout>` よりカジュアルな印象で、文章が続くときの箸休めにも向く。

| prop        | 型                  | デフォルト | 説明                                          |
| ----------- | ------------------- | ---------- | --------------------------------------------- |
| `character` | `string`            | なし       | キャラ画像のパス（`public/images` 配下）。省略可 |
| `name`      | `string`            | なし       | 話し手の名前（画像の下に小さく表示）。省略可  |
| `side`      | `'left' \| 'right'` | `'left'`   | 吹き出しを左右どちらに出すか                  |

```mdx
<SpeechBubble character="/images/question_woman_04_color.png" name="学習者">
  JSXってHTMLみたいだけど、ブラウザはこれをそのまま読めるの？
</SpeechBubble>

<SpeechBubble character="/images/relief_man_color.png" name="先生" side="right">
  いい質問！実はビルド時にただのJavaScriptへ変換されているんだ。
</SpeechBubble>
```

**積極的に使ってください。** 説明が硬くなりがちな箇所や、読者がつまずきやすいポイントでは、`<Figure>`（イラスト）だけでなくこの吹き出しも織り交ぜると、一気に読みやすくなります。キャラクターは**学習者＝`usingcomputer_suit_woman_color.png`、先生＝`oksign_man_color.png`** にサイト全体で統一しています（先生が安心させる場面では `relief_man_color.png` も可）。

**配置は冒頭に固定しないこと。** 章の導入に「学習者の素朴な疑問」を置くのは“つかみ”として有効ですが、それだけにする必要はありません。むしろ**本文中で対話形式が効く場所に自由に置く**のが本来の使い方です。具体的には:

- 難しい概念の**直前**に「それ、〇〇とどう違うの？」と疑問を置き、直後の本文で答える
- 難しいコード例・図の**直後**に「結局どういうこと？」と挟み、先生がひとことで要約する
- ありがちな誤解・ハマりどころの箇所で「つい〇〇しちゃうけど、ダメなの？」と差し込む
- 「学習者が疑問 → 先生が答える」の往復は、必ずしも連続2連で置かず、**疑問だけ置いて直後の地の文で答える**形でもよい

目安は章あたり2〜4個。使いすぎると逆にうるさくなるので、「ここは言葉で説明するより会話の方が腑に落ちる」と思った箇所に絞って配置します。

#### `<Marker>`

本文中の重要な一文やキーワードに、蛍光ペンのような下線マーカーを付ける。見出しだけでなく、通常の段落内でも使える。

`<Callout>` ほど強い囲みは不要だが、「ここは読者に覚えてほしい」「実務で特に効くポイント」として視線を止めたい場合に使う。
教科書コンテンツでは、重要な定義・判断基準・ハマりやすい注意点などに、必要に応じて `<Marker>` を入れる。

```mdx
<Marker>外部ライブラリの戻り値の型がexportされていない場合でも、ReturnTypeで型を抽出できます。</Marker>
```

段落の一部だけを強調することもできる。

```mdx
実務では、<Marker>型を自分で書き直すより、既存の関数から抽出する</Marker>方が安全な場面があります。
```

基本は1文または文中の短いフレーズに使う。長い文章に付けたい場合は複数行で書いてもよいが、段落全体・箇条書き全体・表・コードブロックを丸ごと囲まない。

```mdx
<!-- 短い重要文 -->
<Marker>重要な一文を1行で囲みます。</Marker>

<!-- 長い重要文 -->
<Marker>
  Next.js 16では、従来の `middleware.ts` というファイル規約が非推奨になり、`proxy.ts`
  にリネームされました。
</Marker>
```

使いすぎるとページ全体が騒がしくなり、どこが本当に重要なのか分かりにくくなる。
章の内容を見て、読者の理解に役立つ箇所へ絞って使う。

#### `<TailwindPreview>`

Tailwindのクラスで作ったUIサンプルを、本文中に実表示するためのプレビュー枠。Tailwind CSS本のように「コードだけでは完成形が想像しにくい」章で使う。

| prop     | 型       | デフォルト  | 説明                 |
| -------- | -------- | ----------- | -------------------- |
| `title`  | `string` | `'Preview'` | プレビュー枠の見出し |
| `children` | `ReactNode` | なし | 表示したいサンプルUI |

```mdx
<TailwindPreview title="ボタンの見た目">
  <div className="flex gap-3">
    <button className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white">
      送信
    </button>
    <button className="rounded-md border border-blue-600 px-4 py-2 text-sm font-semibold text-blue-600">
      キャンセル
    </button>
  </div>
</TailwindPreview>
```

実表示サンプルは読者の理解に直結するため、Tailwind・CSS・UIコンポーネント系の章では、主要なコード例の直後に入れる。MDX内ではReact JSXとして書くため、実表示部分は `class` ではなく `className` を使う。

#### 新しいコンポーネントを追加する

`src/components/mdx-content.tsx` の `sharedComponents` オブジェクトに登録すると、すべての MDX で使用可能になる。

```tsx
import NewComponent from '@/app/books/_components/NewComponent';

const sharedComponents = {
  MermaidDiagram,
  Figure,
  Callout,
  SpeechBubble,
  NewComponent, // 追加
};
```

---

## スタイリング

### 本文（prose）

章の本文は `@tailwindcss/typography` の `prose prose-gray` クラスで描画される。Tailwind CSS v4 では `globals.css` に `@plugin "@tailwindcss/typography"` を記載して有効化している。

### コードブロック

`rehype-pretty-code` が生成する `[data-rehype-pretty-code-figure]` セレクタに対してカスタムスタイルを `globals.css` で定義している。テーマは `github-dark`。

### インラインコード

`.prose :not(pre) > code` セレクタで、`var(--muted)` 背景のスタイルを適用している。

---

## AIによるコンテンツ作成ガイド

ウェブエンジニア問題集（study.ntorelabo.com）の教科書を、AIに作成・追加してもらうときに使うプロンプトと添付ファイルのリスト。

> **改善タスクの指示書集は [docs/books/delegation-prompts.md](./delegation-prompts.md) にある。** SEO・UX改善（未執筆章の執筆、公式リンク横展開、OG画像、章末フィードバック、GSC分析）は優先度順の指示書をコピペして委任する。委任時は「devサーバーは1セッションだけ」「同じ本を並行編集しない」を必ず守る。

### 規約の優先度 — チェックリストではなくガードレール

本ファイルの執筆ルールは、すべてが同じ重みではない。**3層に分けて適用する**こと。

1. **必須層（違反は差し戻し）** — 守らないと実害が出るルール。
   frontmatterの形式 / H1なし・H2始まり / draft運用（執筆完了時に `draft: true` を削除） /
   構文・引数表・戻り値の明示 / 内部・外部リンクのルール / 外部URLの実在確認 / 章末のクイズ導線
2. **原則層（外すなら理由が要る）** — 基本は守るが、題材に合わなければ省略してよい。
   ビジュアル要素の密度（3〜4画面に1つ） / 「よくあるハマりどころ」の節 / 次章への橋渡し文
3. **裁量層（題材次第・数合わせ禁止）** — 「効く場所に入れる」もの。規定数を満たすこと自体に価値はない。
   吹き出しの数と位置 / Mermaid図の有無 / `<Marker>` / `<Callout>` の使用量

**最悪の失敗は「形式チェックは通るが中身が浅い章」**である。構成ルールはSEOの直接要因ではなく、
検索意図に答える中身を支える間接装置にすぎない。吹き出しやイラストを「規定数を満たすため」に
入れるくらいなら省くこと。読者がテンプレ臭を感じた瞬間に、これらの装置の効果は消える。

### 添付ファイルのリスト

#### 毎回必須（仕様理解用）

| ファイル          | パス例                           | 用途                                                   |
| ----------------- | -------------------------------- | ------------------------------------------------------ |
| 仕様書            | `docs/books/guide.md`（本ファイル）    | 本機能の全体仕様                                       |
| Velite設定        | `velite.config.ts`               | frontmatterスキーマ確認                                |
| MDXコンポーネント | `src/components/mdx-content.tsx` | 使えるカスタムコンポーネント（MermaidDiagram等）の把握 |

#### サンプル（トーン参考用）

| ファイル                  | 用途                     |
| ------------------------- | ------------------------ |
| 既存本の `index.yaml` 1つ | メタデータのトーン       |
| 既存本のMDX 1〜2章        | 本文のトーン・構成・粒度 |

#### 任意（SEO戦略を考えてもらう場合）

| ファイル           | 用途                                     |
| ------------------ | ---------------------------------------- |
| `src/lib/books.ts` | categoryToBookMap の現状確認             |
| サイトURL          | カテゴリ構成・既存の本のラインナップ確認 |

---

### パターンA: 新しい本をゼロから作る

```
ウェブエンジニア問題集（https://study.ntorelabo.com/）の教科書コンテンツを
新規で1冊作りたい。

# 前提
- サイトはクイズ中心の学習サイト、教科書はクイズのインプット教材
- 想定読者は駆け出しエンジニア
- SEOはロングテール狙い（章タイトル=具体的な検索クエリ）
- 添付ファイルは本機能の仕様書・Velite設定・既存本のサンプル

# 作りたい本
テーマ: [ここに書く、例: TypeScript入門]
対応クイズカテゴリ: [ここに書く、例: ts-general]
章数: [ここに書く、例: 10章]

# 進め方
1. 本のタイトル案を複数出して
2. 章構成（各章のfrontmatterのtitleをロングテール意識で）を提示して
3. 承認したら執筆開始
4. まず1章だけ書いて、トーン確認後に残りを書く

# 守ってほしい制約
- H1は本文に書かない（H2始まり）
- frontmatterは title / description / order の3つ
- MermaidDiagramが使える（<-->は使わず-->のみ、ラベルは短く）
- テキストが続いて単調にならないよう、<Figure>（イラスト）と<SpeechBubble>（吹き出し）を意識的に挟む（吹き出しは学習者→先生の往復、章あたり2〜4個目安）
- 重要な定義・判断基準・ハマりやすい注意点には、必要に応じて <Marker> を入れる
- メソッド・API・関数を解説するときは「構文（引数）」と「戻り値」を必ず明示する（MDNの代わりに使える粒度に）
- 次章への橋渡し文で締める

# 添付ファイル
- docs/books/guide.md（本ファイル）
- velite.config.ts
- mdx-content.tsx
- 既存本のindex.yaml 1つ
- 既存本のMDX 1〜2章（トーン参考）
```

---

### パターンB: 既存の本に章を追加する

```
既存の本に章を1つ追加したい。

# 対象の本
- bookSlug: [例: git]
- 追加したい章のテーマ: [例: git cherry-pickの使い方]
- 章番号: [例: order: 11]

# 添付ファイル
- 追加先の本の既存章MDX 2〜3個（トーン合わせ用）
- docs/books/guide.md（本ファイル）
- velite.config.ts

```

---

### パターンC: テーマ選定から相談したい

```
ウェブエンジニア問題集（https://study.ntorelabo.com/）に新しい教科書を追加したい。
テーマは決まっていないので、SEO観点で勝ちやすいテーマを提案してほしい。

# 前提
- 現在ある本: [例: Next.js、Git]
- 狙いたいSEO戦略: [ロングテール / ビッグワード / 内部回遊重視]
- 避けたい領域: [例: 既に書いたテーマと被るもの]

# やってほしいこと
1. サイトの既存カテゴリを確認（URL渡すので見て）
2. 競合状況を調査
3. 候補テーマを3つ程度、根拠付きで提案
4. 選んだテーマで章構成を設計

# 添付ファイル
- docs/books/guide.md（本ファイル）
- books.ts（categoryToBookMap確認用）
- 既存本のMDX（トーン参考）
```

---

## ビジュアルの方針 — テキストだけが続くページを作らない

このサイトの教科書は、テキストだけが単調に続く技術文書にはしない。読者がスクロールしたときに、イラスト・吹き出し・表・コードブロック・Callout・図解など、**視覚的に変化のある要素が定期的に目に入る**状態を保つ。

### なぜこの方針か

技術書や公式ドキュメントはテキストの密度が高く、読者は必要な情報を探すために流し読みする。文字しかないページは疲労感が強く、離脱率が上がる。このサイトでは「読みやすさ・飽きにくさ」を重視し、ビジュアル要素で緩急をつけることを設計方針としている。

### 具体的なルール

- **スクロール3〜4画面分（約300〜400vh）の中に、最低1つはビジュアル要素（`<Figure>`・`<SpeechBubble>`・`<MermaidDiagram>`・表・コードブロック）を置く。** テキストだけの区間が長く続くのはNG
- **`<Figure>` のイラストはバリエーションを出す。** `public/images` にある画像を幅広く使い、1章の中で同じイラストを繰り返さない。本全体でも特定の画像に偏らないよう意識する。内容に完全に一致する画像がなくても構わない — 雰囲気が合っていれば十分
- **`<SpeechBubble>` は冒頭だけでなく本文中に分散させる。** 「学習者の疑問 → 地の文で回答」「難しい説明の後に先生がひとことで要約」など、会話が自然に入る場所に置く
- **`<Marker>` は重要文の視線止めとして使う。** 定義・クイズで問われそうな要点・実務上の判断基準・ハマりやすい注意点に入れる。段落全体を囲むのではなく、読者に覚えてほしい1文または短いフレーズに絞る
- **`<Callout>` は補足・注意・コラムの種類に応じて `type` を使い分ける。** 見た目の色と形が変わることで、ページに視覚的なリズムが生まれる
- **セクションの冒頭が章タイトル → 導入文 → テーブル → 長い説明文…と硬い要素だけで続く場合は、途中にイラストか吹き出しを差し込んで崩す**

### チェック方法

章を書き終えたら、開発サーバーでページを上から下までスクロールして確認する。「この辺りはテキストと表しかないな」と感じる区間があれば、`<Figure>` か `<SpeechBubble>` を追加する。

---

## MDX記述ルール

### frontmatter

```yaml
---
title: '章タイトル（SEO意識・検索クエリとして成立する形）'
description: '1〜2文の説明'
order: 1
---
```

### 本文の構成パターン

```
（本文先頭、H1なし）
導入の1〜2段落
（冒頭に <SpeechBubble> で学習者の素朴な疑問を置くとつかみが良い）

## H2見出し1
（本文・コード・表）
（難しい概念の直前や、ハマりどころの箇所に <SpeechBubble> を差し込む ← 冒頭に限らない）
（重要な定義・判断基準・ハマりやすい注意点には、必要に応じて <Marker> を入れる）

## H2見出し2
（本文・Mermaid図 / 文章が続くなら <Figure> でイラストを挟む）
（読者に特に覚えてほしい1文があれば <Marker> を使う）

...

## よくあるハマりどころ
（実務で遭遇するトラブル集 / 「つい〇〇しちゃうけど…」の <SpeechBubble> が効く）

## ちゃんと使うためのポイント
- 箇条書きで重要点をまとめ

次の章への橋渡し文
```

> `<SpeechBubble>` は**冒頭に固定しない**。導入のつかみに加えて、つまずきやすい概念の直前・難しいコード例の直後・ハマりどころなど、**本文中で会話が腑に落ちる場所に分散して**配置する。`<Figure>`（イラスト）とあわせて章全体にバランスよく置き、単調さを避けること。特に説明が硬い章・長い章ほど効果的。

> `<Marker>` は、読者が流し読みしても重要な箇所を拾いやすくするための強調。定義・ハマりやすい注意点・実務判断の軸などに使う。`<Callout>` のような補足枠ではないので、長い段落を囲まず「覚えてほしい1文」に絞る。

### メソッド・APIを解説するときは「引数」と「戻り値」を必ず明示する

この教科書は MDN リファレンス（developer.mozilla.org）の代わりに使えることを目指している。読者が `replace()` のように特定のメソッドの使い方を調べに来たとき、**そのメソッドが何を引数に取り、何を返すか**が書いていないとリファレンスとして機能しない。メソッドや関数・組み込みAPIを解説する箇所では、コード例を載せるだけで終わらせず、次の3点をセットで示すこと。

1. **構文（シグネチャ）** — `メソッド名(引数1, 引数2?)` の形。省略可能な引数には `?` を付ける
2. **引数は「表」で示す** — 引数は読者が最も見たい情報。箇条書きで地の文に埋もれさせず、**表でパッと目に入る**形にする。列は `引数 | 説明` または、型・渡せるものが重要なら `引数 | 渡せるもの | 説明`
3. **戻り値** — 表の下に `**戻り値：** …` の1行で添える（「新しい文字列」「`boolean`」「該当なしは `undefined` / `-1` / `[]`」など）

ただし、表は「比較・一覧・引数の整理」に使う。長い説明文や注意点をセルへ詰め込み、横スクロールしないと読めない状態にしない。説明列が1〜2文を超える場合は、表では短い要約だけを書き、詳しい説明は表の下の本文・箇条書き・`<Callout>` に逃がす。メソッド名を多数並べるセルでは、意味のまとまりごとに行を分けるか、章の節へ分割する。

```mdx
**構文：** `str.replace(pattern, replacement)`

| 引数 | 渡せるもの | 説明 |
| ---- | ---------- | ---- |
| `pattern`（第1引数） | 文字列 / 正規表現 | 何を置き換えるか。文字列を渡すと最初の1件だけが対象 |
| `replacement`（第2引数） | 文字列 / 関数 | 何に置き換えるか。`$1` でキャプチャ参照、関数で動的に計算 |

**戻り値：** 置換後の新しい文字列（元の文字列は変わらない）
```

1引数だけのメソッドや、同系統のメソッドが複数並ぶ場合（`includes` / `startsWith` など）は、`メソッド | 引数 | 戻り値` の3列で1つの表にまとめてもよい。

コールバックを取るメソッド（配列の `map` / `filter` など）が連続する章では、各メソッドで `(element, index, array)` を毎回繰り返すと冗長になる。その場合は章の冒頭（または `map` の節）でコールバックの3引数を**1つの表**にまとめて示し、個々のメソッドでは**戻り値の扱いの違い**にフォーカスする、という整理でよい。実例は `content/books/javascript/08-string-methods.mdx`（文字列メソッド）と `07-arrays.mdx`（配列メソッド）を参照。

### Mermaidの安全な書き方

使える構文:

- `flowchart TB` / `flowchart LR`
- `gitGraph`
- 矢印は `-->` と `---` のみ
- ノード: `A["短いラベル"]`
- エッジラベル: `A -->|ラベル| B`

避けるもの:

- `<-->` などの双方向矢印（MDXがJSXと誤認識する）
- 長い日本語ラベル（改行や崩れの原因）
- 深いsubgraphネスト

### 記述例

```mdx
<MermaidDiagram
  chart={`
flowchart LR
    A["作業"] -->|add| B["ステージング"]
    B -->|commit| C["リポジトリ"]
`}
/>
```

---

## デプロイ後の作業

新しい本を追加したら、以下の6つをすべて更新する。コンテンツファイル（`content/books/`）の追加だけではVeliteが自動検出するが、テーマ・表示順・告知はコード側の設定が必要。**1つでも飛ばすと、本は公開されているのに一覧で色が付かない・お知らせに出ないという中途半端な状態になる。最後の項目まで実行すること。**

### 1. テーマカラーの設定（`src/lib/book-theme.ts`）

`bookThemeMap` に新しい本のスラッグとテーマカラーを追加する。未設定の場合は `DEFAULT_THEME`（amber）が使われる。

```ts
const bookThemeMap: Record<string, BookTheme> = {
  // ... 既存のテーマ
  'new-book-slug': {
    cardBg: 'bg-orange-100', // カードの背景色
    iconBg: 'bg-orange-200', // アイコンの背景色
    iconText: 'text-orange-700', // アイコンのテキスト色
    accent: 'text-orange-700', // アクセント色（「読む →」など）
    accentHover: 'group-hover:text-orange-700',
    badgeBg: 'bg-white', // 「全N章」バッジの背景
    badgeText: 'text-orange-700', // 「全N章」バッジのテキスト色
  },
};
```

**使用済みの色と対応する本:**

| 色       | Tailwind  | 使用中の本                  |
| -------- | --------- | --------------------------- |
| 緑       | `emerald` | system-design               |
| 黄       | `amber`   | javascript                  |
| 紺       | `indigo`  | typescript                  |
| 水色     | `cyan`    | react-learning              |
| 青       | `blue`    | css-basics                  |
| 紫       | `violet`  | tailwind-css                |
| 濃紫     | `purple`  | cs-basics                   |
| グレー   | `zinc`    | next-js                     |
| ピンク   | `rose`    | git-basic                   |
| スレート | `slate`   | unit-testing                |
| オレンジ | `orange`  | http-and-web-api            |
| ティール | `teal`    | integration-and-e2e-testing |

新しい本を追加する場合は、上記と被らない色を選ぶ。候補: `red`, `lime`, `sky`, `fuchsia`, `pink` など。

### 2. 表示順の設定（`src/lib/books.ts`）

`BOOK_ORDER` 配列に新しい本のスラッグを追加する。配列の順番がそのまま `/books` ページの表示順になる。未登録の本は末尾に表示される。

```ts
export const BOOK_ORDER = [
  'system-design',
  'http-and-web-api',
  'javascript',
  // ... 追加したい位置に挿入
] as const;
```

トップページの教科書欄は6冊。`PINNED_BOOK_SLUGS` の4冊を固定で出し、残りの2冊は公開日が新しい順に選ぶ。`HIDDEN_FROM_TOP_SLUGS` の本は、公開日が新しくてもトップページには出さない。

ヘッダーの「教科書」メニューは分野ごとに並ぶ。同じファイルの `BOOK_MENU_GROUPS` に、新しい本のスラッグとメニュー用の短い書名を追加する。追加しない本は「その他」に出る。

### 3. 公開日とNEWバッジ（`content/books/{bookSlug}/index.yaml`）

`index.yaml` の `publishedAt` に公開日を `YYYY-MM-DD` 形式で設定する。公開日から1か月以内は、トップページと `/books` のカードにNEWバッジ（赤いパルスアニメーション付き）が自動表示される。期限後に手動で外す作業は不要。

```yaml
title: '新しい本のタイトル'
description: '本の説明'
publishedAt: '2026-09-22'
```

### 4. クイズカテゴリとの連携（`src/lib/books.ts`）

対応するクイズカテゴリがある場合は `categoryToBookMap` に追加する。

```ts
const categoryToBookMap: Record<string, string> = {
  nextjs: 'next-js',
  'react-basic': 'react-learning',
  'new-quiz-category': 'new-book-slug', // 追加例
};
```

これでクイズカテゴリページに教科書バナーが自動表示される。

### 5. 本内検索サジェスト（`src/app/books/_constants/searchSuggestions.ts`）

新しい本のスラッグをキーにして、サイドバー検索の候補語を追加する。候補は多すぎると目次を圧迫するため、主要概念・頻出語・クイズで探されやすい語を10〜15件程度に絞る。

**この項目だけは、新しい本を追加したとき以外にも随時更新してよい。** 既存の本に章を追加したときや、あとから「この語で探されそうだ」と気づいたときは、そのつどサジェストを足す。判断基準と入れ替えの考え方は「[章を追加したら検索サジェストを見直す](#章を追加したら検索サジェストを見直す)」を参照。

```ts
export const BOOK_SEARCH_SUGGESTIONS: Record<string, readonly string[]> = {
  'new-book-slug': ['主要語1', '主要語2', 'よく検索される語'],
};
```

追加後は、対象の `/books/{bookSlug}` または章ページを開き、検索欄をフォーカスしたときに候補が表示されることを確認する。

### 6. トップページのお知らせ（`src/app/page.tsx`）

**忘れられやすいので必ず実行する。** `src/app/page.tsx` の `NEWS` 配列の**先頭**に、新しい本の告知を追加する。配列は新しい順に並んでおり、トップページの「お知らせ」セクションに表示される（初期表示は5件）。

```ts
const NEWS: { date: string; text: string; link?: string }[] = [
  {
    date: '2026/08/20',
    text: '教科書「C#入門 — .NETで動く言語の基礎」を公開しました。型・クラス・LINQ・非同期処理まで全14章です',
    link: '/books/csharp',
  },
  // ... 既存のお知らせ
];
```

| フィールド | 内容 |
| ---------- | ---- |
| `date` | 公開日（`YYYY/MM/DD`） |
| `text` | 何を公開したかを1文で。本のタイトルと扱う範囲を入れる |
| `link` | `/books/{bookSlug}` |

お知らせ側のNEWバッジも `date` から自動判定され、1か月を過ぎると非表示になる。

章を追加しただけのときは不要。**新しい本の公開・大きな機能追加のときだけ**書く。

---

## 今後の拡張候補

- **進捗管理** — ログインユーザーの既読状態を DB に保存し、サイドバーにチェックマークを表示
- **クイズ導線** — MDX 内に `<QuizLink category="react-basic" />` のようなコンポーネントを埋め込み、該当箇所のクイズへ誘導
- **検索** — Velite の出力からインデックスを生成し、全文検索を提供
