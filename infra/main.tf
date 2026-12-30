variable "account_id" {
  type = string
  validation {
    condition     = can(regex("^[0-9]{12}$", var.account_id))
    error_message = "Supply your verified personal account number."
  }
}
variable "alert_email" { type = string }
variable "reserve_two" {
  type    = bool
  default = true
}
provider "aws" {
  region              = "ca-central-1"
  allowed_account_ids = [var.account_id]
  default_tags {
    tags = { Project = "aegis-v2", Teardown = "2027-01-06" }
  }
}
locals {
  name      = "aegis-v2"
  parameter = "/aegis-v2/reviewers"
}
resource "aws_dynamodb_table" "runs" {
  name         = local.name
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "pk"
  range_key    = "sk"
  attribute {
    name = "pk"
    type = "S"
  }
  attribute {
    name = "sk"
    type = "S"
  }
}
resource "aws_cloudwatch_log_group" "logs" {
  name              = "/aws/lambda/${local.name}"
  retention_in_days = 7
}
resource "aws_iam_role" "reader" {
  name               = "aegis-v2-reader"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Principal = { Service = "lambda.amazonaws.com" }, Action = "sts:AssumeRole" }] })
}
resource "aws_iam_role_policy" "read" {
  name = "aegis-read"
  role = aws_iam_role.reader.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["dynamodb:GetItem", "dynamodb:Query"], Resource = aws_dynamodb_table.runs.arn },
    { Effect = "Allow", Action = ["ssm:GetParameter"], Resource = "arn:aws:ssm:ca-central-1:${var.account_id}:parameter${local.parameter}" },
    { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.logs.arn}:*" }
  ] })
}
resource "aws_lambda_function" "review" {
  function_name                  = local.name
  role                           = aws_iam_role.reader.arn
  runtime                        = "nodejs24.x"
  handler                        = "index.handler"
  filename                       = "${path.module}/lambda.zip"
  source_code_hash               = filebase64sha256("${path.module}/lambda.zip")
  memory_size                    = 256
  timeout                        = 6
  reserved_concurrent_executions = var.reserve_two ? 2 : -1
  environment {
    variables = { TABLE = aws_dynamodb_table.runs.name, PARAMETER = local.parameter }
  }
  depends_on = [aws_iam_role_policy.read]
}
resource "aws_apigatewayv2_api" "api" {
  name          = local.name
  protocol_type = "HTTP"
}
resource "aws_apigatewayv2_integration" "review" {
  api_id                 = aws_apigatewayv2_api.api.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.review.invoke_arn
  payload_format_version = "2.0"
  timeout_milliseconds   = 7000
}
resource "aws_apigatewayv2_route" "review" {
  api_id    = aws_apigatewayv2_api.api.id
  route_key = "$default"
  target    = "integrations/${aws_apigatewayv2_integration.review.id}"
}
resource "aws_apigatewayv2_stage" "review" {
  api_id      = aws_apigatewayv2_api.api.id
  name        = "$default"
  auto_deploy = true
  default_route_settings {
    throttling_burst_limit = 8
    throttling_rate_limit  = 2
  }
}
resource "aws_lambda_permission" "api" {
  action         = "lambda:InvokeFunction"
  function_name  = aws_lambda_function.review.function_name
  principal      = "apigateway.amazonaws.com"
  source_arn     = "${aws_apigatewayv2_api.api.execution_arn}/*"
  source_account = var.account_id
}
resource "aws_budgets_budget" "account" {
  name         = "aegis-v2-account"
  budget_type  = "COST"
  limit_amount = "5"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"
  dynamic "notification" {
    for_each = toset(["1", "3", "5"])
    content {
      comparison_operator        = "GREATER_THAN"
      threshold                  = tonumber(notification.value)
      threshold_type             = "ABSOLUTE_VALUE"
      notification_type          = "ACTUAL"
      subscriber_email_addresses = [var.alert_email]
    }
  }
}
output "reviewer_url" { value = aws_apigatewayv2_api.api.api_endpoint }
