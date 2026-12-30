# AWS には接続せず、作られる設定の内容だけを確かめる
mock_provider "aws" {
  mock_data "aws_caller_identity" { defaults = { account_id = "123456789012" } }
  mock_resource "aws_dynamodb_table" { defaults = { arn = "arn:aws:dynamodb:ap-northeast-1:123456789012:table/mock" } }
  mock_resource "aws_iam_role" { defaults = { arn = "arn:aws:iam::123456789012:role/mock" } }
  mock_resource "aws_cloudwatch_log_group" { defaults = { arn = "arn:aws:logs:ap-northeast-1:123456789012:log-group:mock" } }
  mock_resource "aws_lambda_function" { defaults = { invoke_arn = "arn:aws:apigateway:ap-northeast-1:lambda:path/mock" } }
  mock_resource "aws_apigatewayv2_api" {
    defaults = {
      api_endpoint  = "https://mock.execute-api.ap-northeast-1.amazonaws.com"
      execution_arn = "arn:aws:execute-api:ap-northeast-1:123456789012:mock"
    }
  }
  mock_resource "aws_s3_bucket" { defaults = { arn = "arn:aws:s3:::mock" } }
  mock_resource "aws_cloudfront_function" { defaults = { arn = "arn:aws:cloudfront::123456789012:function/mock" } }
  mock_resource "aws_cloudfront_distribution" { defaults = { arn = "arn:aws:cloudfront::123456789012:distribution/mock" } }
}

variables { alert_email = "alert@example.com" }

run "settings" {
  command = apply

  assert {
    condition     = alltrue([for key in ["block_public_acls", "block_public_policy", "ignore_public_acls", "restrict_public_buckets"] : aws_s3_bucket_public_access_block.site[key]])
    error_message = "S3 は非公開にする"
  }
  assert {
    condition     = !can(regex("dynamodb:(Scan|\\*)", aws_iam_role_policy.api.policy)) && strcontains(aws_iam_role_policy.api.policy, "dynamodb:Query")
    error_message = "Lambda に全件読み取りを許可しない"
  }
  assert {
    condition     = one(aws_cloudfront_distribution.site.ordered_cache_behavior).cache_policy_id == "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"
    error_message = "API はキャッシュしない"
  }
  assert {
    condition     = length(aws_budgets_budget.monthly.notification) == 2
    error_message = "予算の通知を2段階で送る"
  }
}

run "email_required" {
  command = plan
  variables { alert_email = "invalid" }
  expect_failures = [var.alert_email]
}
