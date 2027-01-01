# DynamoDB だけを作る。画面や API（1つ上の main.tf）とは別に作成・削除できるよう、状態ファイルも分ける。
# 検証用なので terraform destroy でデータも一緒に消える。本番では deletion_protection_enabled を true にする。

terraform {
  required_version = ">= 1.17"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.75" }
  }
}

locals {
  prefix = "quiz-verify"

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
