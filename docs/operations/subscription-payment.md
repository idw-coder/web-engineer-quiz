# サブスクリプション決済

Stripe Checkout を使った Pro プランの申し込み。受付は止めてあり、Stripe のテスト用の設定だけがある。払っている人はいない。

## 受付の切り替え

`STRIPE_CHECKOUT_ENABLED=true` のときだけ申し込める。それ以外では、管理者を含む全員が申し込めない。判定はサーバー側で行い、画面は `GET /api/payment/config` の結果を見て「準備中」を表示する。

解約や支払い方法の変更ができるよう、管理ポータルと Webhook は受付を止めていても動く。

## プラン

| プラン | 価格 | サーバーに送る `plan` | Price ID の環境変数 |
|---|---|---|---|
| Pro（月額） | ¥980 | `pro_monthly` | `STRIPE_PRO_MONTHLY_PRICE_ID` |
| Pro（年額） | ¥7,980 | `pro_yearly` | `STRIPE_PRO_YEARLY_PRICE_ID` |

Price ID が空のプランは、受付中でも「準備中」になる。画面からは Price ID を受け取らない。受け取ると、同じ Stripe アカウントの別の価格で加入できてしまうため。

## API

処理は `src/lib/server/payment.ts`、受け口は `src/lib/server/api.ts` にある。データは DynamoDB に保存する。

| API | ログイン | 内容 |
|---|---|---|
| `GET /api/payment/config` | 不要 | 受付中かどうかと、申し込めるプラン |
| `POST /api/payment/subscription` | 必要 | 申し込み画面のURLを返す。受付停止中と Price ID 未設定は503、不正な `plan` は400 |
| `POST /api/payment/portal` | 必要 | 管理ポータルのURLを返す。Stripe の顧客情報がなければ400 |
| `GET /api/payment/status/:sessionId` | 必要 | 自分の決済の状態 |
| `GET /api/payment/history` | 必要 | 自分の決済の一覧。画面はまだない |
| `POST /api/webhook/stripe` | 不要（署名を検証） | Stripe からの通知 |

申し込むと `pending` の決済を保存してから URL を返し、Webhook で状態を変える。

| イベント | 処理 |
|---|---|
| `checkout.session.completed` | `completed` にし、金額と通貨を保存する |
| `checkout.session.expired` | `expired` にする |
| `payment_intent.payment_failed` | `failed` にする |
| `invoice.payment_succeeded` | 2回目以降の課金を新しく記録する |

Pro プランの加入状態の判定と、広告の非表示などの特典は、まだ実装していない。

## 手元で試す

1. Stripe のテストモードで月額と年額の価格を作る
2. `.env.local` に `STRIPE_SECRET_KEY`、2つの Price ID、`STRIPE_CHECKOUT_ENABLED=true` を入れる
3. `stripe listen --forward-to localhost:3000/api/webhook/stripe` を動かし、表示された `whsec_` で始まる値を `STRIPE_WEBHOOK_SECRET` に入れる
4. `/payment` から、テストカード `4242 4242 4242 4242` で申し込む

## 受付を始めるとき

1. 加入状態の判定と特典を実装する。あわせて、支払いの失敗の記録を直す。今の Stripe の API では、サブスクリプションの `checkout.session.completed` と請求書の通知に PaymentIntent の番号が入らないので、`payment_intent.payment_failed` が届いても、どの決済か分からず `failed` にならない
2. 本番用の価格を作り、本番のコンテナの環境変数に、本番用の `STRIPE_SECRET_KEY` と2つの Price ID を入れる
3. Stripe に Webhook `https://<本番ドメイン>/api/webhook/stripe` を登録し、上の表の4つのイベントを選ぶ。署名シークレットを `STRIPE_WEBHOOK_SECRET` に入れる
4. `STRIPE_CHECKOUT_ENABLED=true` を入れてコンテナを作り直し、トップページのお知らせを直す
