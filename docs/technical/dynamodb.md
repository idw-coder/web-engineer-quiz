# DynamoDB

クイズ、ユーザー、回答履歴、決済を保存する。アプリのコードは MySQL を使わない。本番はまだ MySQL 版が動いていて、切り替えの準備中。

- 個別の `route.ts` がない `/api/*` は `src/app/api/[...path]/route.ts` が受け、Hono（`src/lib/server/api.ts`）に渡す
- ページは APIを通さず、`src/lib/server/quizApi.ts` から直接読む
- 接続先は `src/lib/server/db.ts` で決める。`DYNAMODB=aws` を付けたときだけ AWS、それ以外は DynamoDB Local（127.0.0.1:8010）
- 本番のコンテナには、`DYNAMODB=aws`、`TABLE_PREFIX`、`FRONTEND_URL` と、2つのテーブルだけを読み書きできる AWS の認証情報が要る

## 手元で動かす

```bash
pnpm db:up            # DynamoDB Local
pnpm test:api
pnpm import:quizzes   # ローカルの mysql コンテナからクイズだけを読み、全問を照合する
pnpm import:users     # ユーザー、回答履歴、決済も移して照合する
pnpm db:down
```

DynamoDB Local はメモリ上で動くので、コンテナを止めるとデータは消える。

## AWS のテーブル

本番用のテーブル `quiz-prod-quiz` と `quiz-prod-user`、サーバー専用の IAM ユーザー `quiz-app-prod` を `infra/main.tf` で作ってある。Terraform 1.17 以上が必要。

テーブルには削除保護と、過去35日の好きな時点に戻せるバックアップ（ポイントインタイムリカバリ）を付けている。バックアップは無料枠の対象外で、保存量に応じて料金がかかる。IAM ユーザーができるのは、2つのテーブルの行の読み書きだけ。アクセスキーは状態ファイルに残さないよう、Terraform では作らない。

読み書きの料金が増えないよう、プロビジョンドモードで量を固定し、オートスケーリングは使わない。確保した量の合計が、読み込みキャパシティーユニット25以下、書き込みキャパシティーユニット25以下であれば、[毎月の無料利用枠](https://aws.amazon.com/jp/dynamodb/pricing/)に収まる。合計は同じアカウント・同じリージョンの全テーブルで数え、対象は標準テーブルクラスに限る。今は2つのテーブルでちょうど25ずつ使っているので、テーブルや量を増やすと料金がかかる。

```bash
export AWS_PROFILE=<作成できる権限のあるプロファイル>
terraform -chdir=infra init
terraform -chdir=infra plan -out=prod.tfplan   # 変わるものの一覧。まだ何も変えない
terraform -chdir=infra apply prod.tfplan
```

状態ファイル `infra/terraform.tfstate` は手元にだけ置き、Git に入れない。なくすと、Terraform で変更も削除もできなくなる。

## MySQL からのデータの移行

`pnpm import:quizzes` と `pnpm import:users` は、テーブルの中身を MySQL と同じにし、全部の行を照合する。違う行だけを書き、余分な行は消すので、途中で失敗してもやり直せる。期限の切れたログインと、ユーザーのいない回答は移さない。

番号の行（`COUNTER`）があるテーブルは、移行済みとして上書きしない。手元でやり直すときは、`pnpm db:down` と `pnpm db:up` でデータを消す。

AWS に書くときは、`--rehearse`（番号の行を書かない予行）か `--final` を付け、`DOCKER_HOST=ssh://…` で本番のサーバーの MySQL を読む。手順は [本番を DynamoDB に切り替える手順](../operations/dynamodb-cutover.md)。

## 問題一覧の使い回し

カテゴリーの問題一覧の行（`CATQUIZ#`）は、サーバーのメモリに5分持って使い回す（`src/lib/server/listings.ts`）。問題一覧、カテゴリーとタグの問題数、検索は、すべてここから作る。表示のたびに全問を読むと、1回で約50使い、固定した量（毎秒20）を超えるため。カテゴリー名、タグ名、問題の本文と選択肢は毎回読む。

クイズを登録・変更・削除すると、そのカテゴリーの一覧だけを次の表示で読み直す。サーバーが複数あるときや、スクリプトでテーブルを直接書き換えたときは、反映まで最大5分かかる。読み込みが固定した量を超えて断られたら、前の一覧を1分使う。

## キーワード検索

`GET /api/quiz/search?q=` は、問題文と解説文から探す。DynamoDB には文章の中の言葉を探す機能がないので、一覧の行に解説文の文字だけを持たせ、メモリの中で探す（`src/lib/server/search.ts`）。

## ログイン

本人の確認は Google に任せ、パスワードは持たない。ログイン状態は、ランダムなトークンを httpOnly の Cookie に入れ、DynamoDB にはそのハッシュだけを保存して管理する（7日間）。

別のサイトから勝手に操作を送られないよう、ログインの Cookie が付いた変更（GET・HEAD 以外）は、`Origin` ヘッダーが `FRONTEND_URL` と同じときだけ受け付ける。Cookie の `SameSite=Lax` だけでは、同じドメインの別のサブドメインからの送信を防げない。手元の既定は `http://localhost:3000`。別のポートで動かすときは `FRONTEND_URL=http://localhost:3001 pnpm dev --port 3001` のように指定する。本番で `FRONTEND_URL` がなければ、ログインも変更も受け付けない。

## MySQL版と違う点

- Microsoft ログインはない。Google と同じメールアドレスなら、Google でログインして同じデータを使える
- キーワード検索は全角と半角を区別せず、`%` と `_` もそのままの文字として探す。MySQL と違い、濁点・半濁点の有無は区別する（「パス」で「バス」は出ない）。削除したカテゴリーの問題は出さない
- エージェント用の登録は1回30問まで（これまでは50問）。DynamoDB のトランザクションが100操作までのため
- カテゴリーの問題数に、削除済みのクイズを含めない
- 回答履歴を1件保存したときの応答に、番号（id）を含めない
- エージェント用APIの回数制限は、直近60秒ではなく1分ごとの区切りで数える
- 管理画面の CSV の取り込みと書き出しはない
- 決済の申し込みは `STRIPE_CHECKOUT_ENABLED=true` のときだけ始められる。admin だけが常に申し込める例外はない

## まだ確かめられていないこと

- 本物の DynamoDB での、トランザクション同士の競合（DynamoDB Local は同じようには再現しない）
- 本番のサーバーから読んだときの応答時間
- Google の実際のログイン
