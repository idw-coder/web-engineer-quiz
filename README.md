<p align="center">
  <img src=".github/assets/weqLogo.png" alt="Web Engineer Quiz" width="240">
</p>

# ウェブエンジニア問題集

[![Deploy Next.js to Lightsail via GHCR](https://github.com/idw-coder/web-engineer-quiz/actions/workflows/deploy.yml/badge.svg)](https://github.com/idw-coder/web-engineer-quiz/actions/workflows/deploy.yml)
[![Open in Visual Studio Code](https://img.shields.io/static/v1?logo=visualstudiocode&label=&message=Open%20in%20Visual%20Studio%20Code&labelColor=2c2c32&color=007acc&logoColor=007acc)](https://open.vscode.dev/idw-coder/web-engineer-quiz)

![Next.js 16](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS 4](https://img.shields.io/badge/Tailwind%20CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![MySQL 8.4](https://img.shields.io/badge/MySQL-8.4-4479A1?logo=mysql&logoColor=white)
![Stripe](https://img.shields.io/badge/Stripe-635BFF?logo=stripe&logoColor=white)

ウェブエンジニア向けの無料学習サイト。公開URLは https://study.ntorelabo.com 。

- **教科書**（`/books`）: MDXで書いた章を Velite でビルドして表示する
- **クイズ**（`/quiz`）: DynamoDB に保存した問題を、`backend` のAPIから読んで出題する
- **ログイン**: Google・Microsoft のOAuth。セッションは DynamoDB と httpOnly cookie で管理する（Microsoft は移行前で、このブランチでは動かない）
- **決済**（`/payment`）: Stripe のサブスクリプション（準備中。`STRIPE_CHECKOUT_ENABLED` で切り替える）

## 技術スタック

- Next.js 16（App Router、webpack ビルド、`output: 'standalone'`）
- React 19 / TypeScript
- Tailwind CSS 4、MUI、Mantine
- Velite（`content/books` のMDX → `.velite/`）
- Hono / DynamoDB（`backend`）
- MySQL 8.4（`mysql2`。まだ移していないキーワード検索・CSV・決済の開始・Microsoftログインだけが使う）
- Stripe

## ローカルで動かす

Node.js 24 を使う（Dockerfile と同じ）。パッケージマネージャーは pnpm で、バージョンは `package.json` の `packageManager` で固定している。

1. 依存パッケージを入れる。`corepack enable` で、`packageManager` に書いたバージョンの pnpm が使われるようになる

   ```bash
   corepack enable
   pnpm install
   ```

2. `.env.example` を `.env.local` にコピーして値を埋める

3. DynamoDB Local とAPIを起動する。クイズの取り込みは、1つ上のディレクトリの `docker-compose.yml` で動かす `mysql` コンテナから読む

   ```bash
   docker compose -f ../docker-compose.yml up -d mysql
   cd backend
   pnpm install
   pnpm db:up
   pnpm import:quizzes
   pnpm dev
   ```

   サイトは `http://127.0.0.1:8011` のAPIを読む。変えるときは環境変数 `BACKEND_URL` を指定する

4. 別のターミナルで、リポジトリの直下からdevサーバーを起動する

   ```bash
   pnpm dev
   ```

   http://localhost:3000 を開く。

**devサーバーは1つだけ起動する。** `pnpm dev`・`pnpm build`・`pnpm exec velite` はどれも `.velite/` を書き換えるため、2つ同時に動かすと `.velite/chapters.json` が壊れて全ページが500になる。手順と復旧方法は [AGENTS.md](AGENTS.md) にある。

## コマンド

| コマンド                 | 内容                                        |
| ------------------------ | ------------------------------------------- |
| `pnpm dev`               | Velite を実行してから devサーバーを起動する |
| `pnpm build`             | Velite を実行してから本番ビルドする         |
| `pnpm start`             | ビルド済みのアプリを起動する                |
| `pnpm lint`              | ESLint                                      |
| `pnpm check:content`     | `content/books` のMDXを検査する             |
| `pnpm exec tsc --noEmit` | 型チェック                                  |

## ディレクトリ

| パス            | 内容                                                 |
| --------------- | ---------------------------------------------------- |
| `src/app`       | ページと、`backend/` へまだ移していない API（`src/app/api`） |
| `backend`       | API（Hono + DynamoDB）。`src/app/api` にない `/api/*` はここへ送る |
| `src/lib`       | 共通処理。サーバー専用のものは `src/lib/server`      |
| `content/books` | 教科書のMDX。1冊が1ディレクトリ                      |
| `db/migrations` | スキーマ変更のSQL                                    |
| `docs`          | 仕様・運用メモ。入口は [docs/README.md](docs/README.md) |

## デプロイ

`main` に push すると GitHub Actions（[.github/workflows/deploy.yml](.github/workflows/deploy.yml)）が次を実行する。

1. Docker イメージをビルドして GHCR に push する
2. Lightsail に SSH で入り、`docker compose pull` と `up -d` で `nextjs` コンテナを入れ替える

`NEXT_PUBLIC_*` の値はビルド時に埋め込むため、GitHub の Secrets から `build-args` で渡している。

## ドキュメント

- 作業ルール: [AGENTS.md](AGENTS.md)
- 教科書の仕様と執筆ルール: [docs/books/guide.md](docs/books/guide.md)
- そのほか: [docs/README.md](docs/README.md)
