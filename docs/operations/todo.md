# 手作業のTODO

エージェントの権限ではできず、人が管理画面などで行う作業。終わったら行を消す。

## 本番クイズの修正（aws-basic）

既存クイズの更新はエージェントに許可していないため、管理画面で直す。
修正文はこのファイルからコピーする。本番ページの表示からコピーすると、ブラウザ拡張の広告（例「 Java講座を探す」）が紛れ込む。
直したら `pnpm quiz:list --category aws-basic` で本番の内容を確認する。

### [ ] 205 aws-lambda-serverless（2026-12-22）

編集: https://study.ntorelabo.com/admin/quizzes/205/edit

解説の「…コンテナイメージでのデプロイにも対応しています。」の直後にある「 Java講座を探す」を消す。

### [ ] 581 aws-vpc-public-subnet-requirement（2026-12-22）

編集: https://study.ntorelabo.com/admin/quizzes/581/edit

解説の2か所を差し替える。正解と選択肢は変えない。

1つ目。変更前:

```
具体的には、送信先0.0.0.0/0のルートのターゲットとしてIGWが指定されている必要があります。
```

変更後:

```
よく使うのは送信先0.0.0.0/0のルートですが、送信先がもっと狭いルートでも、ターゲットがIGWならパブリックサブネットです。
```

2つ目。変更前:

```
NATゲートウェイ自体はパブリックサブネットに配置されますが、NATゲートウェイがあることでサブネットがパブリックになるわけではありません。
むしろNATゲートウェイを使うサブネットはプライベートサブネットです。
```

変更後:

```
ゾーンNATゲートウェイはパブリックサブネットに置きますが、置いただけでサブネットがパブリックになるわけではありません。リージョナルNATゲートウェイは、パブリックサブネットに置かずに使えます。
```

根拠:
- https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html
- https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html
- https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateways-regional.html
