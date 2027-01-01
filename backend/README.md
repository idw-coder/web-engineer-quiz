# backend

クイズサイトのAPIを Hono + Lambda + DynamoDB に移せるかを確かめる試作。
手元では DynamoDB Local（127.0.0.1:8010）に接続する。`DYNAMODB=aws` を付けたときだけ AWS の DynamoDB に接続する。

## AWS の構成

<p align="center">
  <img src="docs/architecture.drawio.svg" alt="利用者のアクセスをCloudFrontが受け、Next.jsのSSGで作った画面はS3から返し、/api/ で始まるURLはAPI GatewayからLambdaに渡す。LambdaはDynamoDBのデータとSSMの秘密情報を使い、CloudWatch Logsにログを残す" width="800">
</p>

AWS に今あるのは、検証用の DynamoDB のテーブル2つだけ。2026-12-30 に S3 と CloudFront を作って表示を確かめ、削除した。画面の静的化（Next.js SSG）はこれから。

## 手元で動かす

```bash
pnpm install
pnpm db:up            # DynamoDB Local
pnpm test
pnpm import:quizzes   # ローカルの mysql コンテナからクイズだけを読み、全問を照合する
pnpm import:users     # ユーザー、回答履歴、決済も移して照合する（個人情報を含むので、AWS には書き込まない）
pnpm dev              # http://127.0.0.1:8011/api
pnpm db:down
```

DynamoDB Local はメモリ上で動くので、コンテナを止めるとデータは消える。
サイト本体の `../src/lib` にある判定用の関数（`agentQuizCreateRules.ts` など）を直接読み込んでいる。

## AWS の DynamoDB だけを試す手順

作るのは `infra/db/main.tf` のテーブル2つ（`quiz-verify-quiz` と `quiz-verify-user`）だけ。

読み書きの料金が増えないよう、プロビジョンドモードで量を固定し、オートスケーリングは使わない。確保した量の合計が、読み込みキャパシティーユニット25以下、書き込みキャパシティーユニット25以下であれば、[毎月の無料利用枠](https://aws.amazon.com/jp/dynamodb/pricing/)に収まる。合計は同じアカウント・同じリージョンの全テーブルで数え、対象は標準テーブルクラスに限る。今は2つのテーブルでちょうど25ずつ使っているので、テーブルや量を増やすと料金がかかる。

```bash
export AWS_PROFILE=<作成できる権限のあるプロファイル>
terraform -chdir=infra/db init
terraform -chdir=infra/db plan -out=verify.tfplan   # 作るものの一覧。まだ何も作らない
terraform -chdir=infra/db apply verify.tfplan
pnpm test:aws                                       # 同時書き込みのテスト。空のテーブルでしか動かない
terraform -chdir=infra/db apply -replace='aws_dynamodb_table.main["quiz"]' -replace='aws_dynamodb_table.main["user"]'   # テストのデータを消す
DYNAMODB=aws TABLE_PREFIX=quiz-verify pnpm import:quizzes
DYNAMODB=aws TABLE_PREFIX=quiz-verify pnpm dev
terraform -chdir=infra/db destroy                   # 終わったら消す。データも消える
```

## AWS に検証環境を作る手順

画面の設定は `infra/main.tf`、API の設定は `infra/api/main.tf` にある。API は `api_enabled` を `true` にするまで作られず、先に上の手順で DynamoDB を作っておく必要がある。Terraform 1.17 以上が必要。

```bash
pnpm test:infra                                   # AWS に接続せずに設定を確かめる
export AWS_PROFILE=<作成できる権限のあるプロファイル>
pnpm build
terraform -chdir=infra plan -out=verify.tfplan   # 作るものの一覧。まだ何も作らない
terraform -chdir=infra apply verify.tfplan
terraform -chdir=infra destroy                   # 終わったら消す。データも消える
```

- 出力された `site_url` を使い、SSM パラメータストアに `/quiz-verify/FRONTEND_URL` などを SecureString で登録する（名前の一覧は `src/config.ts`）。Terraform では管理しないので、`destroy` のあとに手で消す
- Google ログインも試すときは、Google の OAuth 設定に `<site_url>/api/auth/google/callback` を追加する
- 費用の通知は、AWSアカウントにすでにある予算（アカウント全体が対象）を使う。Terraform では作らない
- 状態ファイル `infra/terraform.tfstate` は手元にだけ置き、Git に入れない。なくすと `destroy` で消せなくなる

## ユーザーのデータの移行

`pnpm import:users` で、ユーザー、権限、ログイン状態、回答履歴、決済を `user` テーブルに移す。書いたあとにテーブル全体を MySQL の内容と比べ、失敗したときは空のテーブルからやり直す。期限の切れたログインと、ユーザーのいない回答は移さない。

本番で移す前に、次の準備が要る。

- 今は AWS への書き込みを止めてあるので、固定した書き込みの量（毎秒10）に合わせた速さで書くように直してから外す
- 本番の MySQL と Next.js のコンテナの時刻が、どちらも UTC であることを確かめる（`docker exec nextjs date +%Z`）。回答の日時は、時差の情報なしで保存されているため。開発用の MySQL には、Mac から保存した日本時間の回答が少し混ざっていて、9時間ずれて移る
- 移している間に変わらないよう、サイトへの書き込みを止める

## 問題数の保存

カテゴリー一覧とタグ一覧の問題数は、`quiz` テーブルの1行（`COUNTS`）に保存して使い回す。表示のたびに全問を数えると、1回で読み込みを約50使い、固定した量（毎秒20）を超えるため。クイズを登録・変更・削除すると保存した数を無効にし、次に読まれたときに数え直す。無効にできなかったときも、5分で数え直す。

## キーワード検索

`GET /api/quiz/search?q=` は、問題文と解説文から探す。DynamoDB には文章の中の言葉を探す機能がないので、カテゴリーごとの一覧の行（`CATQUIZ#`）に解説文の文字だけを持たせ、全問を Lambda のメモリに読んで探す（`src/search.ts`）。読んだ内容は5分使い回すため、クイズの変更が検索に出るまで最大5分かかる。読み込みは Lambda 1台につき5分に1回で、固定した量を超えて断られたら1分待つ。

2027-01-01 より前に取り込んだテーブルの一覧の行には解説文がないので、`pnpm import:quizzes` で取り込み直してから使う。

## ログイン

本人の確認は Google に任せ、パスワードは持たない。ログイン状態は、ランダムなトークンを httpOnly の Cookie に入れ、DynamoDB にはそのハッシュだけを保存して管理する（7日間）。

別のサイトから勝手に操作を送られないよう、ログインの Cookie が付いた変更（GET・HEAD 以外）は、`Origin` ヘッダーが `FRONTEND_URL` と同じときだけ受け付ける。Cookie の `SameSite=Lax` だけでは、同じドメインの別のサブドメインからの送信を防げない。手元の既定は `http://localhost:3000`。画面を別のポートで動かすときは `FRONTEND_URL=http://localhost:3001 pnpm dev` のように指定する。

## 今のAPIと違う点

- Microsoft ログインはない。Google と同じメールアドレスなら、Google でログインして同じデータを使える
- キーワード検索は全角と半角を区別せず、`%` と `_` もそのままの文字として探す。MySQL と違い、濁点・半濁点の有無は区別する（「パス」で「バス」は出ない）。削除したカテゴリーの問題は出さない
- エージェント用の登録は1回30問まで（これまでは50問）。DynamoDB のトランザクションが100操作までのため
- カテゴリーの問題数に、削除済みのクイズを含めない
- 回答履歴を1件保存したときの応答に、番号（id）を含めない
- エージェント用APIの回数制限は、直近60秒ではなく1分ごとの区切りで数える
- CSV の取り込みで新しいタグを作ったあとにクイズの保存が失敗すると、タグだけ残る

## まだ移していないもの

Stripe の決済開始と管理画面へのリンク、CSV の文字列の解析と書き出し

## まだ確かめられていないこと

- 本物の DynamoDB での、トランザクション同士の競合（DynamoDB Local は同じようには再現しない）
- Lambda の起動時間と、東京リージョンでの応答時間
- Google の実際のログイン
