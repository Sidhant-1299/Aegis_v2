# AGENTS.md

Aegis is a release recommendation lab. It checks whether an AI analyst's SHIP / HOLD / REVIEW answer
follows a fixed policy and matches the release evidence. It never deploys anything it reviews.

## Goal (set 2026-12-30)

1. Run it in real AWS with Terraform.
2. Serve it live on the owner's domain with a read-only guest sign-in.
3. Replace synthetic data with real release evidence and real model answers.

## Layout

- `src/verify.mjs` policy and checks; `src/run.mjs` scoring; `src/Lab.jsx` UI
- `src/{Results,Stage,Tiles,Texture,Releases,Case,Recheck}.jsx` pages; `src/{facts,words,json}.mjs` counts, wording and the repeated-key check
- `server/` one request handler (`http.mjs`), sign-in (`session.mjs`), disk and DynamoDB stores
- `infra/` Terraform; runbook in `infra/README.md`
- `research/` model protocol (`pilot.py`), isolated CLI runner (`runner.py`), stress test (`challenge.py`), Gemini judge (`gemini_judge.py`), publishable copies (`publish.py`), evidence capture (`capture.py`), snapshots in `real/`

## Toolchain

Pinned binaries live in `.tools/` (gitignored; SHA-256 verified on download):
Terraform 1.17.3, Node 24.24.0 (matches the `nodejs24.x` Lambda runtime).

```bash
export PATH="$PWD/.tools/terraform-1.17.3:$PWD/.tools/node-v24.24.0-darwin-x64/bin:$PATH"
npm ci && npm test && npm run research && npm run package
terraform -chdir=infra fmt -check && terraform -chdir=infra validate
```

## Rules

- `terraform apply`, `destroy`, `scripts/owner.mjs publish|access` and anything that bills (model calls)
  need the owner's approval for that specific action. Plans and read-only AWS calls are fine.
- Change AWS through Terraform, not the CLI or console.
- Never commit or print tokens, keys, state, plans or `.local/`. Never sync test identities to AWS.
- Publish and create users from a clean `.local/`; remove test identities after testing.
- Keep claims honest: say what is synthetic, what is a proxy, what was not run. A field-check pass does
  not mean the explanation is true. `valid` labels come only from a person who reviewed that answer.
- Never tune evidence, labels or policy to improve a result.

## AWS facts (checked 2026-12-30)

- This repo is public. Account numbers and the live URL are in `.local/aws.md` (ignored); keep them out of git.
- Region `us-east-2`, profile `default` (IAM user `project-admin`).
  `export AWS_PROFILE=default AWS_REGION=us-east-2`
- Free Tier account in an AWS Organization managed by another account. Its service control policy
  denies at least DynamoDB outside `us-east-1`/`us-east-2`.
- **Live since 2026-12-30:** `terraform -chdir=infra output -raw reviewer_url` (`challenge-v1`, `claude-gpt-1`, `gpt-claude-1`; published runs cannot be changed, so a labelled version needs new IDs).
  Budget US$50/month, alerts at 10/25/50. State is only in `infra/aegis-private.tfstate` on the owner's Mac.
- `project-admin` deploys using `infra/deployer-policy.json`; an account admin must attach changes to it.
- The policy uses `apigateway:*` on listed paths on purpose: creating a tagged stage is authorized as
  `apigateway:TagResource`, which the IAM editor rejects as nonexistent. Do not narrow it to verbs.
- Lambda concurrency limit and Bedrock quotas are unknown (not permitted to read). `reserve_two` stays false.
- DNS is managed outside this AWS account.

## Real evidence

`python3 -I research/capture.py research/real/snapshots-YYYY-MM-DD.json` (needs `gh auth login`).
GitHub keeps check results for 90 days at most, so never overwrite or delete a snapshot file.

Use `snapshots-2026-12-30-v2.json`: 37 releases (16 SHIP, 14 HOLD, 7 REVIEW by policy). The file without `-v2`
is superseded: it missed reruns, later reviews and reopened issues (found in review). Fields are proxies,
defined in the file's `proxies` key. Only 29 evidence sets are distinct; report 29 cases, not 37. Weak points:

- Pass rate counts CI jobs completed by publish time. Grafana runs most checks afterwards (9-16 counted).
- Blocker counts use today's labels, not the labels at publish time.
- Null QA means no approving review was found on a linked pull request, not that nobody tested the release.

## Status

- [x] AWS config repaired (backup at `~/.aws/config.bak-2026-12-30`), toolchain installed
- [x] Guest sign-in: `/login`, 8-hour signed cookie, tests in `test/login.test.mjs`
- [x] Optional custom domain in Terraform (two-stage, external DNS); domain part not applied
- [x] Real evidence captured
- [x] Applied 11 resources, published `baseline`, added `guest`; access and Chrome sign-in checked live
- [x] Owner chose the AWS address; no custom domain
- [ ] Test live revocation of a guest (covered by unit tests only)
- [x] Reminder email 09:00 and shutdown 23:59 Toronto time on `closes_on` (2027-01-17) are live and the email
  subscription is confirmed. Shutdown tested with a temporary schedule on 2026-12-30 (site returned 503).
- [x] Permissions boundary on both roles and the session-signing fix are live (2026-12-30); access rechecked.
  The scheduled shutdown and reminder have not been rerun since the boundary was added
- [ ] After it closes: any later apply reopens the site; run the destroy plan to remove everything
- [x] `pilot.py start --snapshot` builds prompts from real evidence, one case per distinct evidence set
- [x] Cross-model runner built, reviewed by Codex (12 findings fixed) and rehearsed with the real CLIs on a local fake server. Runs `.local/real-a` (Claude answers, GPT judges) and
  `.local/real-b` (the reverse) go through Claude Code and Codex, not the bare APIs. Do not print answers by model.
  Prompts are `analyst-2` and `judge-2`; do not change the wording once a real call has been made
- [x] 3-case pilot run both ways on 2026-12-30 (12 calls, no retries or contamination)
- [x] Study plan fixed in `research/STUDY_PLAN.md` after a Codex research review; matched stress test built in
  `research/challenge.py` and tested with fake models only. Do not change sentences, seed or bands once Part 1 resumes
- [x] Part 1 calls finished 2026-12-30: 116 of 116 usable, no contamination. Codex reconnected by itself after a rate limit
  in 3 calls, so their latency is inflated. Plan and code hashes from before the calls are in `.local/plan-lock.txt`
- [ ] Owner: approve the stress test (126 calls) after the reviews below
- [x] Gemini (`gemini-4-neon`, high) judged all 58 answers; results in `research/RESULTS.md`. Say "agree", never "correct", without human labels
- [ ] Postponed by the owner: review all 58 answers with `python3 research/review.py .local/real-review --quick` to set `valid`, then check the 63 stress-test sentences
- [x] Redesign approved by the owner (black, live pipeline, tiles drawn from evidence), checked by an independent UI reviewer (8 findings fixed)
  and live since 2026-12-30 with both real runs and Gemini's verdicts. Preview with real results: `node scripts/preview.mjs <publish.json>...`
  after `npm run demo`; restart it after each build. Request limit raised to 10/second, burst 40, because a page load makes 9 requests
- [ ] Test in Safari, Firefox and on a real phone
- [ ] Update `Aegis_Research_Brief_v2.pdf`: it predates the real runs and says no live model ran (no source file in the repo)
- [x] CI pins Terraform 1.17.3
