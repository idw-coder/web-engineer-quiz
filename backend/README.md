# backend

クイズサイトのAPIを Hono + Lambda + DynamoDB に移せるかを確かめる試作。
手元では DynamoDB Local（127.0.0.1:8010）にだけ接続し、AWS には接続しない。

## AWS の構成

<p align="center">
  <img src="docs/architecture.drawio.svg" alt="利用者のアクセスをCloudFrontが受け、Next.jsのSSGで作った画面はS3から返し、/api/ で始まるURLはAPI GatewayからLambdaに渡す。LambdaはDynamoDBのデータとSSMの秘密情報を使い、CloudWatch Logsにログを残す" width="800">
</p>

図は [draw.io](https://app.diagrams.net/) で `docs/architecture.drawio.svg` を開くと編集できる。AWS にはまだ作っておらず、画面の静的化（Next.js SSG）もこれから行う。

## 手元で動かす

```bash
pnpm install
pnpm db:up            # DynamoDB Local
pnpm test
pnpm import:quizzes   # ローカルの mysql コンテナからクイズだけを読み、全問を照合する
pnpm dev              # http://127.0.0.1:8011/api
pnpm db:down
```

DynamoDB Local はメモリ上で動くので、コンテナを止めるとデータは消える。
サイト本体の `../src/lib` にある判定用の関数（`agentQuizCreateRules.ts` など）を直接読み込んでいる。

## AWS に検証環境を作る手順（未実行）

設定は `infra/main.tf` にまとめてある。Terraform 1.17 以上が必要。

```bash
pnpm test:infra                                   # AWS に接続せずに設定を確かめる
export AWS_PROFILE=<作成できる権限のあるプロファイル>
pnpm build
terraform -chdir=infra plan -var alert_email=<通知先> -out=verify.tfplan   # 作るものの一覧。まだ何も作らない
terraform -chdir=infra apply verify.tfplan
terraform -chdir=infra destroy -var alert_email=<通知先>                   # 終わったら消す。データも消える
```

- 出力された `site_url` を使い、SSM パラメータストアに `/quiz-verify/FRONTEND_URL` などを SecureString で登録する（名前の一覧は `src/config.ts`）。Terraform では管理しないので、`destroy` のあとに手で消す
- Google ログインも試すときは、Google の OAuth 設定に `<site_url>/api/auth/google/callback` を追加する
- 状態ファイル `infra/terraform.tfstate` は手元にだけ置き、Git に入れない。なくすと `destroy` で消せなくなる

## 今のAPIと違う点

- エージェント用の登録は1回30問まで（今は50問）。DynamoDB のトランザクションが100操作までのため
- カテゴリーの問題数に、削除済みのクイズを含めない
- 回答履歴を1件保存したときの応答に、番号（id）を含めない
- エージェント用APIの回数制限は、直近60秒ではなく1分ごとの区切りで数える
- CSV の取り込みで新しいタグを作ったあとにクイズの保存が失敗すると、タグだけ残る

## まだ移していないもの

Microsoft ログイン、Stripe の決済開始と管理画面へのリンク、CSV の文字列の解析と書き出し、検索API、タグ1件の取得、カテゴリー別のタグ一覧、画面

## まだ確かめられていないこと

- 本物の DynamoDB での、トランザクション同士の競合（DynamoDB Local は同じようには再現しない）
- Lambda の起動時間と、東京リージョンでの応答時間
- Google の実際のログイン
