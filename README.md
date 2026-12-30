# Aegis v2 | Release recommendation lab

**Should you trust an analyst who recommends shipping when 998 of 1,000 tests pass?** Open Aegis_v2.html locally. In Payments API one critical defect overrides QA approval. Edit JSON, change SHIP to HOLD and replace the reason with “One critical defect remains open.” Run checks. Aegis accepts the corrected response while deployment stays blocked. The demo has no deployment control.

Independent AI-assisted prototype. The 20 examples are designed synthetic answers on 12 unique snapshots. There are no company records, live model results or deployed services in this package. Keep this archive private. The offline HTML is self-contained and readable by anyone holding a copy.

## Results

| Cumulative check | Invalid accepted | Valid rejected | Abstentions |
| --- | ---: | ---: | ---: |
| Schema | 10/12 | 0/8 | 0 |
| Add exact policy decision | 4/12 | 0/8 | 0 |
| Add evidence fields | 2/12 | 0/8 | 0 |
| Model judge | N/A | N/A | 20 |
| Hybrid without a judge | N/A | N/A | 10 |

The hybrid preserves ten deterministic blocks. No judge evaluated the other ten. There is no measured improvement or judge cost. Inspect R-259 for a QA contradiction and R-260 for a missing operations ticket. Export results downloads the frozen experiment even after a temporary edit. Export case includes the current answer. See results.json for full rows and references.

## Reproduce locally

Use Node 24, npm, Python 3.11+ and zip. No cloud account is required.

```bash
npm ci
npm test
npm run research
npm run evaluate
npm run package
npm run build
npm run dev:next -- --hostname 127.0.0.1
```

Next.js at http://127.0.0.1:3000 is development-only, without authentication. Its POST /api/evaluate route reloads trusted data for the original case and ignores supplied evidence. The client checks server agreement. The offline export in dist/index.html runs in the browser. Both use src/verify.mjs. The reproducible report in src/run.mjs keeps labels separate from verification. The original replay helper still exports prompts with `node scripts/replay.mjs`. Prefer [the Python protocol](research/README.md) for new experiments.

## Private simulator

Use a separate clean checkout for local testing. Do not sync local test identities to AWS.

```bash
node scripts/owner.mjs add test-reviewer
node scripts/owner.mjs local
python3 scripts/smoke.py
npm run private
```

Use http://127.0.0.1:4173 with alias test-reviewer and the random token in .local/test-reviewer.secret. This simulator binds solely to loopback. Do not forward its HTTP port. A second import of the same ID must fail. To exercise the compact selector, import a separately prepared run. For the browser test install Python Playwright and its Chromium browser, or supply CHROME_BIN. With the server running, run `python3 scripts/browser.py http://127.0.0.1:4173`. Run without arguments for offline checks. To test Next.js pass its local URL. The smoke script starts its own simulator twice, so stop the other instance first.

## Server and trust boundaries

The private path serves React assets and the read-only API from one handler. A per-reviewer credential check precedes all routing. All responses carry no-store. API responses include errors for failed requests and a problems list for failed evaluations. Downloads are built from authorized data in the browser. The reviewer cannot write a run or initiate inference.

| Method | Route | Output |
| --- | --- | --- |
| GET | /api/runs | Agent profile and newest completed summaries first |
| GET | /api/runs/{id} | Frozen rows, case evidence and comparison |
| GET | /api/runs/{id}/cases/{caseId} | Trials for one case |
| POST | /api/evaluate | Temporary verification of id, response and optional runId and trial |

The private POST limit is 16,000 bytes of JSON. An unknown case or trial returns 404. Evidence comes from storage. A valid correction never updates a saved row. All evidence must contain nonnegative safe integer counts and age in hours, total greater than zero, passed no greater than total and a QA value of true, false or null. A missing QA decision is represented by null. An absent required field is invalid. HOLD wins over REVIEW. Raw ratios decide the threshold before display rounding.

The disk adapter publishes with a non-overwriting hard link. DynamoDB uses AGENT#release-01 with PROFILE and RUN#timestamp#id sort keys. Each RUN#id partition receives a conditional LOCK and conditional CASE#id#TRIAL#n writes. Only after all trials succeed does a transaction add COMPLETE and the summary. Readers require COMPLETE. Interrupted imports remain hidden, consume their ID and may require later owner cleanup. Use a fresh ID. Runs are bounded to 150 rows and 1.8 MB before scoring. The small demo loads all summaries. Larger studies would need paginated API responses.

## Verification and limits

Local tests cover trusted evidence, policy boundaries, reviewer access, revocation, immutable imports, HTTP restart persistence, error paths, mocked DynamoDB publication, judge uncertainty and independent labels. The browser journey covered the offline, Next.js and private simulator paths and mobile layout. Node 24 produced the production build. The Lambda package loaded locally and returned 401 without credentials. DynamoDB commands were tested against a simulation only. An emulator run was stopped during automatic review because of unexpected external network access. No successful DynamoDB integration test is claimed.

Read [the AWS runbook](infra/README.md) for account checks, costs, deployment and teardown. Terraform formatting and provider installation worked. Provider validation was blocked by local Unix socket restrictions. GitHub Actions is configured, with no remote CI run claimed. No Terraform plan, apply, model call or application submission was performed.
