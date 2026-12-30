# Reminder email on the last morning, then automatic shutdown that night.
# Closing sets the function's concurrency to 0, so every request fails but no data
# is deleted. A later apply reopens the site; use a destroy plan to remove it.
resource "aws_sns_topic" "owner" {
  name = "${local.name}-owner"
}
resource "aws_sns_topic_subscription" "owner" {
  topic_arn = aws_sns_topic.owner.arn
  protocol  = "email" # Must be confirmed from the inbox before anything is delivered.
  endpoint  = var.alert_email
}
resource "aws_iam_role" "closer" {
  name                 = "${local.name}-closer"
  permissions_boundary = local.boundary
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{
    Effect    = "Allow", Principal = { Service = "scheduler.amazonaws.com" }, Action = "sts:AssumeRole",
    Condition = { StringEquals = { "aws:SourceAccount" = var.account_id } }
  }] })
}
resource "aws_iam_role_policy" "close" {
  name = "aegis-close"
  role = aws_iam_role.closer.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["lambda:PutFunctionConcurrency"], Resource = aws_lambda_function.review.arn },
    { Effect = "Allow", Action = ["sns:Publish"], Resource = aws_sns_topic.owner.arn }
  ] })
}
resource "aws_scheduler_schedule" "remind" {
  name                         = "${local.name}-remind"
  schedule_expression          = "at(${var.closes_on}T09:00:00)"
  schedule_expression_timezone = "America/Toronto"
  flexible_time_window { mode = "OFF" }
  target {
    arn      = "arn:aws:scheduler:::aws-sdk:sns:publish"
    role_arn = aws_iam_role.closer.arn
    input = jsonencode({
      TopicArn = aws_sns_topic.owner.arn
      Subject  = "Aegis closes tonight"
      Message  = "The Aegis demo shuts down automatically at 23:59 Toronto time today. To keep it up, change closes_on in infra/main.tf and apply. To remove everything, follow the shutdown steps in infra/README.md. Please check tomorrow that the site no longer loads."
    })
  }
  depends_on = [aws_iam_role_policy.close]
}
resource "aws_scheduler_schedule" "close" {
  name                         = "${local.name}-close"
  schedule_expression          = "at(${var.closes_on}T23:59:00)"
  schedule_expression_timezone = "America/Toronto"
  flexible_time_window { mode = "OFF" }
  target {
    arn      = "arn:aws:scheduler:::aws-sdk:lambda:putFunctionConcurrency"
    role_arn = aws_iam_role.closer.arn
    input = jsonencode({
      FunctionName                 = aws_lambda_function.review.function_name
      ReservedConcurrentExecutions = 0
    })
  }
  depends_on = [aws_iam_role_policy.close]
}
