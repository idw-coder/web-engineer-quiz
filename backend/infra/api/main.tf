# API（Lambda・API Gateway）。DynamoDB のテーブルは先に infra/db で作っておく。1つ上の main.tf の 変数 api_enabled を true にすると作られる。

terraform {
  required_providers {
    aws     = { source = "hashicorp/aws" }
    archive = { source = "hashicorp/archive" }
  }
}

variable "prefix" { type = string }
variable "region" { type = string }

data "aws_caller_identity" "current" {}

# ---- Lambda ----

data "archive_file" "api" {
  type        = "zip"
  source_dir  = "${path.module}/../../dist"
  output_path = "${path.module}/../../data/lambda.zip"
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/aws/lambda/${var.prefix}-api"
  retention_in_days = 14
}

resource "aws_iam_role" "api" {
  name = "${var.prefix}-api"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "lambda.amazonaws.com" } }]
  })
}

resource "aws_iam_role_policy" "api" {
  name = "api"
  role = aws_iam_role.api.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        # Scan は許可しない。全件読み取りが紛れ込んだら、ここで失敗して気づける
        Effect   = "Allow"
        Action   = [for action in ["GetItem", "Query", "PutItem", "UpdateItem", "DeleteItem", "BatchWriteItem", "ConditionCheckItem"] : "dynamodb:${action}"]
        Resource = [for name in ["quiz", "user"] : "arn:aws:dynamodb:${var.region}:${data.aws_caller_identity.current.account_id}:table/${var.prefix}-${name}"]
      },
      {
        # SecureString は AWS 管理の鍵（alias/aws/ssm）で暗号化する前提。この鍵の復号に追加の許可は要らない
        Effect   = "Allow"
        Action   = "ssm:GetParametersByPath"
        Resource = "arn:aws:ssm:${var.region}:${data.aws_caller_identity.current.account_id}:parameter/${var.prefix}"
      },
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.api.arn}:*"
      },
    ]
  })
}

resource "aws_lambda_function" "api" {
  function_name    = "${var.prefix}-api"
  role             = aws_iam_role.api.arn
  runtime          = "nodejs24.x"
  architectures    = ["arm64"]
  handler          = "lambda.handler"
  filename         = data.archive_file.api.output_path
  source_code_hash = data.archive_file.api.output_base64sha256
  memory_size      = 1024
  timeout          = 28 # API Gateway の応答の上限（30秒）より短くする

  environment {
    variables = {
      TABLE_PREFIX   = var.prefix
      PARAMETER_PATH = "/${var.prefix}"
      NODE_OPTIONS   = "--enable-source-maps"
    }
  }

  depends_on = [aws_cloudwatch_log_group.api, aws_iam_role_policy.api]
}

# ---- API Gateway ----

resource "aws_apigatewayv2_api" "api" {
  name          = "${var.prefix}-api"
  protocol_type = "HTTP"
}

resource "aws_apigatewayv2_integration" "api" {
  api_id                 = aws_apigatewayv2_api.api.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.api.invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "api" {
  api_id    = aws_apigatewayv2_api.api.id
  route_key = "ANY /api/{proxy+}"
  target    = "integrations/${aws_apigatewayv2_integration.api.id}"
}

resource "aws_apigatewayv2_stage" "api" {
  api_id      = aws_apigatewayv2_api.api.id
  name        = "$default"
  auto_deploy = true
  default_route_settings {
    throttling_rate_limit  = 5
    throttling_burst_limit = 20
  }
}

resource "aws_lambda_permission" "api" {
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.api.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.api.execution_arn}/*/*"
}

output "domain_name" { value = trimprefix(aws_apigatewayv2_api.api.api_endpoint, "https://") }
output "policy" { value = aws_iam_role_policy.api.policy }
