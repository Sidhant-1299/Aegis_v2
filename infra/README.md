# Private AWS review | manual runbook

**Status on December 30, 2026.** No AWS profile, verified account, service eligibility, plan, deployment or live cost measurements were available here. Terraform 1.12.2 formatted the files and initialized the signed AWS provider. The environment denied its local Unix socket during validate. CI includes validation and has not run remotely. The cloud procedure below, including shutdown, is untested. Stop before apply until validation, account, costs and the actual plan are approved.

## Design

One HTTPS HTTP API with a default route sends requests to a Node 24 Lambda. The network endpoint is internet-reachable if created. The application checks individual Basic credentials before serving any content, using a fresh SSM SecureString read for syntactically valid credentials. Missing or invalid credentials get 401. An unavailable secret fails closed. Use HTTPS exclusively outside loopback. Closing the private browsing session clears browser-held Basic credentials. Revocation affects future requests and cannot retract an already downloaded file.

The Lambda serves a standalone React bundle, not the Next.js runtime. It has read-only GetItem/Query access to this one table, one SSM parameter read and writes to its seven-day log group. The Lambda does not log requests, bodies or headers. No endpoint imports experiments or invokes models. The generated random 256-bit reviewer tokens stay in local mode-0600 files. Only their digests go into a standard SecureString, outside Terraform. Never reuse human passwords. The owner needs separate short-lived permissions for provisioning and importing.

## Preflight and plan

Use a fresh extraction on an encrypted personal workstation. Keep this state directory separate from other projects. Never use an organizational or shared profile. Use a fresh shell with no static AWS credential environment variables. Use a personal short-lived profile you have already configured. Confirm the displayed ARN, account, plan eligibility, region and remaining credit in the console. Do not accept an account upgrade. Confirm that API Gateway HTTP APIs, Lambda, SSM standard parameters, DynamoDB, logging and Budgets are allowed. Check for existing resources with the same name and stop on collision. Never overwrite an existing reviewer parameter.

From the repo root, use Bash with the AWS CLI, Terraform, zip, npm and Node 24 installed.

```bash
umask 077
export AWS_PROFILE=personal-aegis AWS_REGION=ca-central-1
aws sts get-caller-identity
read -rp 'Verified personal account number: ' TF_VAR_account_id
export TF_VAR_account_id
test "$(aws sts get-caller-identity --query Account --output text)" = "$TF_VAR_account_id" || exit 1
aws lambda get-account-settings --query AccountLimit.UnreservedConcurrentExecutions
read -rp 'Owner budget email: ' TF_VAR_alert_email
export TF_VAR_alert_email
npm ci
npm run package
terraform -chdir=infra fmt -check
terraform -chdir=infra init -lockfile=readonly
terraform -chdir=infra validate
terraform -chdir=infra plan -out=review.tfplan
terraform -chdir=infra show review.tfplan
```

The owner email and account ID can appear in state or the plan. Keep both private. No tokens, hashes or provider keys belong in Terraform inputs. The plan should only create the dedicated table, logs, role and inline policy, function and permission, API, integration, default route and stage, and an account-wide budget. Stop on unrelated changes. AWS requires 100 concurrency units to remain unreserved when reserving capacity. If fewer than 102 are available, do not silently remove the limit. Reassess whether to keep the demo offline. Setting TF_VAR_reserve_two=false requires a new risk review and plan.

## Cost review before any apply

US$5 is a monthly target. Account-wide ACTUAL alerts trigger above US$1, $3 and $5. They may lag, count unrelated usage and cannot stop charges. The stage targets 2 requests/second with burst 8. Throttling is best effort. Even rejected traffic can incur invocation charges. At a sustained 2 requests/second for 30 days, there would be about 5.18 million requests. Disable promptly when reviews end.

For scale only, 1,000 HTTP requests at an illustrative $1 per million cost $0.001. With 1,000 Lambda calls, 256 MB, 300 ms average, $0.20 per million requests and $0.0000166667 per GB-second, the function adds about $0.00145. The combined example is about $0.00245 before data transfer, logs, DynamoDB, parameter access, applicable encryption fees, budget features and taxes. These are example rates, not a Canadian quote or an upper bound. Reprice in ca-central-1 with the actual account and plan using the links below. Assume no credits or free usage. Model-provider charges would be separate. No paid calls are part of deployment.

- [AWS pricing calculator](https://calculator.aws/) · [API Gateway](https://aws.amazon.com/api-gateway/pricing/) · [Lambda](https://aws.amazon.com/lambda/pricing/) · [DynamoDB](https://aws.amazon.com/dynamodb/pricing/on-demand/) · [SSM](https://aws.amazon.com/systems-manager/pricing/)
- [AWS Budgets delays](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html) · [HTTP throttling](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html) · [Reserved concurrency](https://docs.aws.amazon.com/lambda/latest/dg/configuration-concurrency.html) · [Runtimes](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html)

## Only after explicit approval

Review the account, exact plan and estimated charges with the owner before applying. Do not share credentials or invite reviewers without separate permission. Use a clean .local directory with no test users. The access command replaces the entire dedicated roster. Never use it on an unrelated parameter. Keep one authoritative local roster. Store token files in a secure password manager and remove local plaintext copies after transfer.

```bash
test "$(aws sts get-caller-identity --query Account --output text)" = "$TF_VAR_account_id" || exit 1
terraform -chdir=infra apply review.tfplan
node scripts/owner.mjs publish baseline "$TF_VAR_account_id"
node scripts/owner.mjs add reviewer01
node scripts/owner.mjs access confirm "$TF_VAR_account_id"
URL=$(terraform -chdir=infra output -raw reviewer_url)
for route in / /app.js /style.css /results.json /api/runs /api/runs/challenge-v1; do
  curl -sS -o /dev/null -w '%{http_code}\n' "$URL$route"
  sleep 1
done
```

Expect 401 for every anonymous request. Verify login over HTTPS in a fresh private window. Inspect R-241, edit, export and reload. Verify credential revocation in a separate session. Check the budget recipient, logs and billing. Do not distribute a URL until these checks pass. For another authorized import use `node scripts/owner.mjs publish .local/pilot01/run.json "$TF_VAR_account_id"` after manually checking all contents for sensitive information. For revocation use `node scripts/owner.mjs revoke reviewer01` followed by the access confirm command above. Use a new alias for a replacement token.

## Shutdown and removal by January 6, 2027, 17:00 Toronto

This is a proposed manual deadline, not automated deletion. Stop earlier if access or costs look wrong. Reconfirm profile, region, account and the dedicated stack before every operation. For emergency shutdown, throttle Lambda to zero. Gateway requests may still cost money. Do not reapply the stack after shutdown. Export any runs you intend to keep before destruction.

```bash
test "$AWS_REGION" = ca-central-1 || exit 1
test -n "$TF_VAR_account_id" || exit 1
test "$(aws sts get-caller-identity --query Account --output text)" = "$TF_VAR_account_id" || exit 1
aws lambda put-function-concurrency --function-name aegis-v2 --reserved-concurrent-executions 0
terraform -chdir=infra state list
terraform -chdir=infra plan -destroy -out=remove.tfplan
terraform -chdir=infra show remove.tfplan
```

Only if the removal plan contains exclusively these Aegis resources and destruction is approved, run the following. Delete the separately managed SSM value only if this deployment created it.

```bash
terraform -chdir=infra apply remove.tfplan
aws ssm delete-parameter --name /aegis-v2/reviewers
terraform -chdir=infra state list
```

Confirm the API is gone, the state list is empty, the parameter is gone, and the account has no remaining Aegis resources. Check billing again after usage has posted. Protect or securely dispose of local state backups, plan files, exported data and token files.
