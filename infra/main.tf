# 本番の DynamoDB のテーブルと、サーバーが使う IAM ユーザーを作る。使い方は docs/technical/dynamodb.md

terraform {
  required_version = ">= 1.17"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.75" }
  }
}

locals {
  prefix = "quiz-prod"

  # 1秒あたりの読み書きの量を固定し、アクセスが急に増えても料金が増えないようにする。超えた分はエラーになる。
  # 無料なのは、同じアカウントの東京リージョンの全テーブルを合わせて、読み取り25・書き込み25まで。
  # オートスケーリングは料金も増えるので使わない
  capacity = {
    quiz = { read = 20, write = 15 }
    user = { read = 5, write = 10 }
  }
}

provider "aws" {
  region = "ap-northeast-1"
  default_tags { tags = { Project = local.prefix } }
}

resource "aws_dynamodb_table" "main" {
  for_each       = local.capacity
  name           = "${local.prefix}-${each.key}"
  billing_mode   = "PROVISIONED"
  read_capacity  = each.value.read
  write_capacity = each.value.write
  hash_key       = "pk"
  range_key      = "sk"

  deletion_protection_enabled = true

  # 過去35日の好きな時点の内容を、新しいテーブルに戻せる
  point_in_time_recovery {
    enabled = true
  }

  attribute {
    name = "pk"
    type = "S"
  }
  attribute {
    name = "sk"
    type = "S"
  }

  # 期限の切れたセッションなどを自動で消す
  dynamic "ttl" {
    for_each = each.key == "user" ? [1] : []
    content {
      attribute_name = "ttl"
      enabled        = true
    }
  }
}

# サーバー専用。2つのテーブルの行の読み書きだけができる。
# アクセスキーは状態ファイルに残さないよう、Terraform では作らない
resource "aws_iam_user" "app" {
  name = "quiz-app-prod"
}

resource "aws_iam_user_policy" "app" {
  name = "dynamodb-items"
  user = aws_iam_user.app.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = [
        "dynamodb:GetItem", "dynamodb:BatchGetItem", "dynamodb:Query",
        "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:BatchWriteItem",
      ]
      Resource = [for table in aws_dynamodb_table.main : table.arn]
    }]
  })
}
