variable "account_id" {
  type = string
  validation {
    condition     = can(regex("^[0-9]{12}$", var.account_id))
    error_message = "Supply your verified personal account number."
  }
}
variable "alert_email" { type = string }
variable "reserve_two" {
  # Needs spare Lambda concurrency above AWS's unreserved minimum. New
  # accounts often have too little; API throttling still bounds traffic.
  type    = bool
  default = false
}
variable "closes_on" {
  # Last day the site is up (Toronto time). Move this date and apply to extend.
  type    = string
  default = "2027-01-17"
  validation {
    condition     = can(formatdate("YYYY", "${var.closes_on}T00:00:00Z"))
    error_message = "Use YYYY-MM-DD."
  }
}
variable "domain_name" {
  # A subdomain such as aegis.example.com. DNS is managed outside this stack.
  type    = string
  default = null
}
variable "domain_validated" {
  # Set true only after the certificate_validation CNAME exists at your DNS host.
  type    = bool
  default = false
}
provider "aws" {
  region              = local.region
  allowed_account_ids = [var.account_id]
  default_tags {
    tags = { Project = "aegis-v2", Teardown = var.closes_on }
  }
}
locals {
  name   = "aegis-v2"
  region = "us-east-2"
  # Created by an account admin from boundary-policy.json; the deployer cannot change it.
  boundary  = "arn:aws:iam::${var.account_id}:policy/aegis-v2-boundary"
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
  name                 = "aegis-v2-reader"
  permissions_boundary = local.boundary
  assume_role_policy   = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Principal = { Service = "lambda.amazonaws.com" }, Action = "sts:AssumeRole" }] })
}
resource "aws_iam_role_policy" "read" {
  name = "aegis-read"
  role = aws_iam_role.reader.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["dynamodb:GetItem", "dynamodb:Query"], Resource = aws_dynamodb_table.runs.arn },
    { Effect = "Allow", Action = ["ssm:GetParameter"], Resource = "arn:aws:ssm:${local.region}:${var.account_id}:parameter${local.parameter}" },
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
  # Once the custom domain serves traffic, close the default execute-api URL.
  disable_execute_api_endpoint = var.domain_name != null && var.domain_validated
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
    throttling_burst_limit = 40
    throttling_rate_limit  = 10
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
  limit_amount = "50"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"
  dynamic "notification" {
    for_each = toset(["10", "25", "50"])
    content {
      comparison_operator        = "GREATER_THAN"
      threshold                  = tonumber(notification.value)
      threshold_type             = "ABSOLUTE_VALUE"
      notification_type          = "ACTUAL"
      subscriber_email_addresses = [var.alert_email]
    }
  }
}
resource "aws_acm_certificate" "site" {
  count             = var.domain_name == null ? 0 : 1
  domain_name       = var.domain_name
  validation_method = "DNS"
  lifecycle { create_before_destroy = true }
}
resource "aws_acm_certificate_validation" "site" {
  count           = var.domain_name != null && var.domain_validated ? 1 : 0
  certificate_arn = aws_acm_certificate.site[0].arn
}
resource "aws_apigatewayv2_domain_name" "site" {
  count       = var.domain_name != null && var.domain_validated ? 1 : 0
  domain_name = var.domain_name
  domain_name_configuration {
    certificate_arn = aws_acm_certificate_validation.site[0].certificate_arn
    endpoint_type   = "REGIONAL"
    security_policy = "TLS_1_2"
  }
}
resource "aws_apigatewayv2_api_mapping" "site" {
  count       = var.domain_name != null && var.domain_validated ? 1 : 0
  api_id      = aws_apigatewayv2_api.api.id
  domain_name = aws_apigatewayv2_domain_name.site[0].id
  stage       = aws_apigatewayv2_stage.review.id
}
output "reviewer_url" {
  value = var.domain_name != null && var.domain_validated ? "https://${var.domain_name}" : aws_apigatewayv2_api.api.api_endpoint
}
output "certificate_validation" {
  description = "Add this record at your DNS host, then set domain_validated=true."
  value = [for o in flatten(aws_acm_certificate.site[*].domain_validation_options) :
  { name = o.resource_record_name, type = o.resource_record_type, value = o.resource_record_value }]
}
output "domain_target" {
  description = "CNAME your subdomain to this hostname."
  value       = one(aws_apigatewayv2_domain_name.site[*].domain_name_configuration[0].target_domain_name)
}
