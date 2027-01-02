# docs 整理メモ

最終確認日: 2026-12-12

## 読む順番

1. `books/guide.md`
   - 教科書（Books）機能の仕様とコンテンツ作成ルールの一次情報。
   - 章を追加・修正するときはまずここを見る。
2. `books/delegation-prompts.md`
   - Books 改善タスクを別AIセッションへ委任するための指示集。
   - 未完了のタスクだけを置く。完了したら削除する（経緯はgit履歴で追える）。
3. `operations/subscription-payment.md`
   - Stripe サブスクリプション画面と正式リリース時の作業メモ。
4. `operations/google-adsense.md`
   - AdSense の読み込み、手動広告、広告非表示制御のメモ。

## ファイル一覧

| ファイル                                   | 位置づけ                                                        | 状態                                                                                      |
| ------------------------------------------ | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `books/guide.md`                           | Books 仕様・制作ガイドの一次情報                                | 現行                                                                                      |
| `books/delegation-prompts.md`              | Books改善の委任用タスク集                                       | 未完了の P6 / P7 と、繰り返し使う手順（クイズ解説強化・Search Console月次分析）                      |
| `operations/subscription-payment.md`       | サブスクリプション決済仕様                                      | 準備中機能。Feature Flag で動作確認可                                                     |
| `operations/google-adsense.md`             | AdSense設定メモ                                                 | 現行                                                                                      |
| `operations/x-account.md`                  | X運用メモ                                                       | 運用メモ。最新数値は要確認                                                                |
| `db/auth-er.md`                            | ログイン関係のER図（ローカルDBの `SHOW CREATE TABLE` から作成） | 現行。`session` テーブルは作成済み。`docs/db/` は `.gitignore` 済みで手元にしかない |
| `operations/dynamodb-cutover.md`           | 本番を MySQL から DynamoDB に切り替える手順                     | 切り替え前。終わったら消す                                                                |
| `technical/known-issues.md`                | 技術的な積み残し（個別の不具合・タスク）                        | 現行。DB認証情報の直書きは完了済み。hydrationエラーとUI/UX指摘、Ubuntu 22.04のサポート終了対応（期限2027-05-31）が未対応 |
| `technical/code-debt.md`                   | 横断的なコード負債と再発防止                                    | 現行。着手は「規約の明文化 → lint → 掃除」の順                                            |
| `technical/dynamodb.md`                    | DynamoDB の使い方、MySQLからの移行手順、MySQL版と違う点         | 現行。本番の切り替えはまだ                                                                |
| `technical/agent-quiz-api.md`              | AIエージェントから本番にクイズを追加する仕組みの設計メモ         | 設計段階・未実装。Codexレビュー反映済み（2026-12-11）                                     |

## 整理の記録

- 2026-12-12: `technical/express-to-nextjs-migration.md` を削除した。移行は完了しており、`/next-api` のパスやJWT認証など現在のコードと食い違う記述が残っていたため（内容はgit履歴にある）。`books/delegation-prompts.md` から完了済みの P8 を削除し、JSクイズ解説強化の章一覧を、公開サイトの目次を見る手順に置き換えた。

## 残っている主な作業（2026-12-12時点）

- 章ごとの動的OG画像を検討する。
- 章末フィードバックウィジェットを設計する。
- X運用メモのサイト数値と自動化方針を最新化する。
- AWS教科書（`content/books/aws-saa-c03`）にAWSコンソールのスクリーンショットを追加する。スクショはユーザーが撮る。S3ライフサイクルの画面は追加済み。
  - 対象は手順を説明する箇所に絞る（例: CodeBuild章、IAMロール・セキュリティグループの設定画面）。UIがよく変わるため全章には入れない
  - アカウントID・ARN・IPアドレス・メールアドレス・アクセスキー・リソース名・URL欄はマスクする
  - 置き場所は `public/images/books/aws-saa-c03/`、webpに変換して `<Figure>` で載せる。キャプションに撮影年月を入れる
  - 未確認: コンソール画面（AWSロゴが写る）を教材に載せてよいか、AWSの規約を確認する
