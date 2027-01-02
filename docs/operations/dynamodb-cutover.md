# 本番を DynamoDB に切り替える手順

本番（Lightsail）の MySQL を DynamoDB に切り替える。サイトを止めるのは「4. 切り替え」の間だけで、数分の見込み。終わったらこの文書は消す。

- サーバーの作業場所は `/var/www/app`（web-engineer-quiz-infra リポジトリ）
- コマンドは、`[Mac]` は web-engineer-quiz、`[サーバー]` は SSH で入った先で実行する
- MySQL のコンテナとデータは、切り替えたあとも残す
- `.env` は2つある。`/var/www/app/.env` はイメージの版（`NEXTJS_TAG`）だけ、`/var/www/app/nextjs/.env` はアプリの設定

## 1. サーバーの確認（見るだけ）

`[Mac]` SSH の設定に、本番のサーバーを `quiz-prod` という名前で登録し、次を確かめる。

```bash
export DOCKER_HOST=ssh://quiz-prod
docker ps                                              # mysql と nextjs が見える
docker exec nextjs date +%Z                            # UTC
docker exec mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysql -u"$MYSQL_USER" -N myapp -e "SELECT @@global.time_zone, @@system_time_zone, TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), NOW()), COUNT(*) FROM quiz"'   # 3つ目が 0
docker exec nextjs sh -c 'for n in FRONTEND_URL GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET QUIZ_AGENT_TOKEN_SHA256 STRIPE_CHECKOUT_ENABLED DYNAMODB; do eval v=\$$n; [ -n "$v" ] && echo "$n あり" || echo "$n なし"; done'
docker exec nextjs printenv FRONTEND_URL NEXT_GOOGLE_CALLBACK_URL   # 秘密の値ではない
docker inspect nextjs --format '{{.Image}}'             # 今動いているイメージ
```

- 時刻が UTC でなければ、回答の日時がずれて移るので、移す前にスクリプトを直す
- スクリプトは、動いている mysql コンテナの `MYSQL_USER` と `MYSQL_PASSWORD` で読む。入れなければ、読み方を先に決め直す
- `FRONTEND_URL` は `https://study.ntorelabo.com`。違えばログインも変更も受け付けないので、2 の 3 で直す
- 新しい版の Google ログインの戻り先は `https://study.ntorelabo.com/api/auth/google/callback` に固定。`NEXT_GOOGLE_CALLBACK_URL` が違えば、Google Cloud の「承認済みのリダイレクト URI」に足す
- `STRIPE_CHECKOUT_ENABLED` と `DYNAMODB` は「なし」

## 2. 準備（サイトは止まらない）

1. web-engineer-quiz-infra の `docker-compose.prod.yml` の `nextjs` を `image: ghcr.io/idw-coder/web-engineer-quiz:${NEXTJS_TAG:-latest}` にする
2. `[サーバー]` 先に `/var/www/app/.env` に `NEXTJS_TAG=<今動いている版のコミット>` を書き、そのあとで 1 の変更を push して反映する。コミットは `[Mac]` `gh run list --workflow deploy.yml --branch main --status success --limit 1 --json headSha` で調べ、そのイメージを `docker pull` して、`docker image inspect` の `Id` が 1 で見たものと同じことを確かめる。固定できるまで 4 に進まない
3. IAM ユーザー `quiz-app-prod` のアクセスキーを作り、画面に出さずに `nextjs/.env` へ `AWS_ACCESS_KEY_ID` と `AWS_SECRET_ACCESS_KEY` として足す。同時に `DYNAMODB=aws` と `TABLE_PREFIX=quiz-prod` も足し、必要なら `FRONTEND_URL` を直す。今の版はこれらを使わないので、動作は変わらない
4. `feat/serverless-backend` に最新の `main` を取り込み、テストをしてから `main` に入れる。GitHub Actions が新しいイメージを作る。版を固定してあるので、本番には出ない
5. `[サーバー]` `docker pull ghcr.io/idw-coder/web-engineer-quiz:<新しいコミット>` でイメージを先に取っておく
6. `[Mac]` web-engineer-quiz と web-engineer-quiz-infra の両方で `gh workflow disable deploy.yml`。切り替え中にほかの push があると、止めたアプリが起動し、MySQL に書き込まれるため。`gh run list --workflow deploy.yml --limit 3` で、どちらにも実行中のものがないことを確かめる

## 3. 予行（サイトは止まらない）

`[Mac]` 本番の MySQL を読み、本番のテーブルに書く。何度でもやり直せる。全部の行を読むので、`quiz-app-prod` ではなく作業用の `quiz-deploy` を使う。

```bash
export DOCKER_HOST=ssh://quiz-prod AWS_PROFILE=quiz-deploy DYNAMODB=aws TABLE_PREFIX=quiz-prod
pnpm import:quizzes --rehearse
pnpm import:users --rehearse
```

`[サーバー]` 新しいイメージを別の名前で一時的に起動し、DynamoDB につながることを確かめて消す。番号の行がないので、このコンテナでは**ログインもクイズの登録もしない**。

```bash
docker run -d --rm --name nextjs-check --env-file nextjs/.env -p 127.0.0.1:3001:3000 ghcr.io/idw-coder/web-engineer-quiz:<新しいコミット>
curl -s -o /dev/null -w '%{http_code} %{time_total}\n' http://127.0.0.1:3001/quiz/aws-basic
docker logs nextjs-check
docker stop nextjs-check
```

## 4. 切り替え（サイトが止まる）

1. `[サーバー]` `docker compose -f docker-compose.prod.yml stop nextjs`
2. `[サーバー]` MySQL のバックアップを取る。MySQL は消さないので、万一のための控え

   ```bash
   umask 077
   docker exec mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysqldump -u"$MYSQL_USER" --single-transaction --no-tablespaces myapp' > ~/backup_before_dynamodb.sql
   ls -l ~/backup_before_dynamodb.sql; tail -1 ~/backup_before_dynamodb.sql   # Dump completed と出る
   ```

3. `[Mac]` 3 と同じ `export` をしたシェルで、`pnpm import:quizzes --final` と `pnpm import:users --final`。予行のあとに変わった行だけを書く。両方が「全 … 行が一致」になるまで進まない
4. `[サーバー]` `/var/www/app/.env` の `NEXTJS_TAG` を新しいコミットにし、`docker compose -f docker-compose.prod.yml up -d nextjs`

3 は、失敗した方だけをもう一度実行すればよい。あきらめるときは、`NEXTJS_TAG` を変えずに `up -d nextjs` をすれば、MySQL のまま再開できる。そのあとやり直すには、`--final` が終わったテーブルの `COUNTER` の行を消す（6 を参照）。

## 5. 確認

- トップ、クイズ、検索、教科書、サイトマップが表示され、`docker logs nextjs` にエラーがない
- ログイン中だった人がログインしたまま。ログアウトして Google でログインし直せる
- 1問解いて、回答が履歴に残る
- 管理画面でクイズを1問変更し、表示に出る。`pnpm quiz:list` が動く

## 6. MySQL に戻すとき

`[サーバー]` `/var/www/app/.env` の `NEXTJS_TAG` を元のコミットに戻し、`docker compose -f docker-compose.prod.yml up -d nextjs`。1分ほどで戻る。

切り替えたあとに DynamoDB に保存した回答や新しいユーザーは、MySQL にはない。戻す判断は、確認が終わるまでの間にする。戻したあとでもう一度切り替えるときは、2つのテーブルの `COUNTER` の行（`quiz-prod-quiz` の `QUIZ`・`CATEGORY`・`TAG`、`quiz-prod-user` の `USER`）を消してから、3 からやり直す。DynamoDB にだけある回答は消えるので、先に件数を確かめる。

MySQL のまま続けるときは、`[Mac]` 両方のリポジトリで `gh workflow enable deploy.yml` をする。`main` には新しい版が入っているので、`NEXTJS_TAG` は元のコミットのままにする。消すと、DynamoDB 版が本番に出る。その間のアプリの変更は、本番に出ない。4 の途中でやめたときも同じ。

## 7. 落ち着いたあと

- `[サーバー]` `/var/www/app/.env` の `NEXTJS_TAG` を消し、**必ず `docker compose -f docker-compose.prod.yml pull nextjs` をしてから** `up -d nextjs` をする。サーバーの `latest` は切り替え前の MySQL 版のままのことがあるため
- `[Mac]` 両方のリポジトリで `gh workflow enable deploy.yml`。これをするまで、push しても本番に出ない
- 2週間ほど問題がなければ、MySQL のコンテナを止める
