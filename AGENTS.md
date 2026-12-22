# 作業ルール

このファイルがこのリポジトリの作業ルールの正本。Codex（ChatGPT）とCursorが自動で読む。Claude Codeは `CLAUDE.md` からこのファイルを取り込む。ChatGPTのブラウザ版など自動で読まないツールに委任するときは、このファイルを貼ること。

## devサーバーとVelite（最重要）

このリポジトリは複数のAIセッションに並行で作業を委任することがある。**devサーバーの多重起動は `.velite/` を破壊する。** 起動そのものは禁止しないが、順番は必ず守ること。

1. **起動前に必ず既存を確認する。** `lsof -nP -iTCP -sTCP:LISTEN | grep node`
2. **すでに立っていたら起動しない。** そのポートを `curl` やブラウザツールで見る
3. **1つも立っていないときに限り、1つだけ起動してよい。** `pnpm dev`（またはpreview_startの `next-dev`）。2つ目は絶対に起動しない
4. 起動したら、そのセッションの間は使い回す。他セッションが使うので、止めるかどうかは任意

- **`pnpm exec velite` を単独で実行しない。** `velite.config.ts` は `clean: true` のため、`.velite/` を消してから作り直す。他セッションのdevサーバーが即座に500になる
- **`pnpm build` も避ける。** 中身は `velite && next build` で、上と同じ破壊が起きる

理由: Veliteのwatchはロックも一時ファイルも使わず `.velite/chapters.json`（約10MB）を直接 `writeFile` する。2プロセスが同時に書くとJSONが壊れ、`Cannot parse JSON: Extra data` で全ページが500になる。MDXを直しても直らない。

復旧: 余分な `next-server` プロセスを止めてから `pnpm exec velite build --clean` を1回（`pnpm exec velite` はdenyのまま。人間が実行する）。

## 表示確認のしかた

1. `lsof -nP -iTCP -sTCP:LISTEN | grep node` で既存のdevサーバーを探す
2. 立っていれば `curl http://localhost:<port>/...` やブラウザツールでそこを見る（**起動しない**）
3. 立っていなければ、上のルールに従って1つだけ起動して確認する

サーバーなしでできる検証は先に済ませておく。

- `pnpm exec tsc --noEmit`
- 記事中の外部URLを `curl -s -o /dev/null -w "%{http_code}" -L <url>` で全件200確認
- 内部リンクの参照先ファイルが実在するかの確認

## 秘密情報のファイル

- **`.env.agent`（エージェント用APIのトークン）と `.env.local` は読まない。** `cat`・エディタ・検索ツールなどで開かず、内容を出力もしない。読んだ内容は利用中のAIサービスに送られるため
- `pnpm quiz:list` の実行はよい。トークンはこのコマンドが読み、画面には出さない

## 本番のクイズを作る・追加するとき

- 「クイズを作って」「本番に追加して」と頼まれたら、先に [docs/technical/agent-quiz-workflow.md](docs/technical/agent-quiz-workflow.md) を読み、その手順に従う
- 根拠は公式ドキュメントで記述ごとに取る。教科書や自分の知識を根拠にしない。誤答の選択肢の根拠も必要
- 本番に登録するのは、本番への追加を明示して頼まれた場合だけ。登録は必ず `pnpm quiz:add` で行い、APIを `curl` などで直接呼ばない
- **`pnpm quiz:add` が409を返したら、slugを変えて送り直さずに止まって報告する**

## コンテンツ（content/books）を書くとき

- 仕様と執筆ルールは [docs/books/guide.md](docs/books/guide.md)。改善タスクの指示書は [docs/books/delegation-prompts.md](docs/books/delegation-prompts.md)
- 同じ本を複数セッションで並行編集しない
- 図はdraw.ioで、シンプルに作る。`public/images` に編集データ入りの `.drawio.svg` を1ファイルだけ置き、表示用と編集用に分けない。AWSのサービスを描くときは、draw.ioのAWSアイコン（`mxgraph.aws4.*`）を使う。アイコンは「背景色で塗った四角に白いマーク」の形に揃え、AWSアカウントのアイコンも同じ大きさにする
- 新規章のファイル名に連番を付けない（URLに残るため）。並び順は frontmatter の `order` で管理する
- **章立て計画のある本は、追加する前にその計画ファイルを読む。** 計画側で最終的な `order` が確定しているので、思いついた順に連番を振ると並びが壊れる。既存章の `order` は動かさず、あいだに差し込むときは小数（`order: 5.5`）＋ `chapterLabel` を使う
- **既存の本に章を追加しただけなら「デプロイ後の作業」1〜6は不要。** ただし、その章で新しい主要概念（API名・キーワード・エラー名など）を扱ったなら、`src/app/books/_constants/searchSuggestions.ts` の検索サジェストは随時足してよい。追加した章は既存読者から見つかりにくいため。基準と入れ替え方は [docs/books/guide.md](docs/books/guide.md) の「章を追加したら検索サジェストを見直す」
- `aws-saa-c03` の目次は章名ではなくサービス名で並べる。章や見出しを足す・変えるときは `src/app/books/_constants/bookIndex.ts` も直し、`node --test scripts/tests/bookIndex.test.mjs` でリンク切れと漏れを確認する
- 章を差し込んだら、**前後の章の「次の章」リンクがずれていないか確認する。** 小数 `order` で割り込むと、既存章の橋渡し文が別の章を指したままになる
- **新しい本を1冊追加したら、`docs/books/guide.md` の「デプロイ後の作業」を1〜6まで全部実行する。** テーマ色・表示順・NEWバッジ・クイズ連携・検索サジェスト・**トップページのお知らせ（`src/app/page.tsx` の `NEWS` 配列）**。特に6番目は忘れられやすい。MDXを置いただけでは公開作業は終わっていない
- **日本語で `**強調**` を閉じるとき、`**` の直前に全角括弧や句読点を置かない。** CommonMarkのflanking規則により太字にならず、`**` がそのまま表示される
  - 誤: `**文（statement）**と、` / 正: `**文**（statement）と、`

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
