# Research protocol

**Question.** When evidence supports the fields but contradicts the explanation, does a blinded model judge reduce false acceptance at an acceptable review burden? The only measured results here are synthetic. No provider is called by this repository.

## Reproduction

Run from the project root. Node 24 and Python 3.11 or later suffice for scoring. Use only synthetic or otherwise approved, non-sensitive inputs. No production records.

1. Run `python3 research/pilot.py start .local/pilot01`. This prepares one snapshot. For the next independent run use `python3 research/pilot.py start .local/study01 --cases 20`. These 20 snapshots are mutually distinct, but may overlap with the original challenge. Repeat the same model and settings with `--trials 3` only if approved. Do not count repetitions as new snapshots.
   For real evidence run `python3 research/pilot.py start .local/github01 --snapshot research/real/snapshots-2026-12-30-v2.json`. Releases with identical evidence become one `G-nn` case. Prompts omit the project name and the reference decision. References come from the written policy, not from an independent person.
2. After separate provider and spending approval, send only each item of prompts.json to the analyst. Record the model identifier, judge identifier if planned, sampling parameters and provider settings in settings.json. Never include keys or credentials. In answers.json use status `ok` for any received response, even bad JSON. Store exact text under raw. Use `timeout` or `skipped` when absent. Optional usage fields are latencyMs, inputTokens, outputTokens and costUSD. Use null for unavailable measurements. Keep the original id and trial.
3. Run `python3 research/pilot.py freeze .local/pilot01`. It freezes the candidate text and settings and separates judge-prompts.json and review.json. Send only the individual judge prompts to a judge in a separate session. Save its raw responses and metrics in judgments.json using the same envelope. The standalone judge requires correct fields, correct decision and supported explanation. The hybrid reuses only the explanation assessment after mandatory deterministic gates. It incurs no extra judge call.
4. Give the human reviewer only review.json and the rubric below. Keep evaluator outcomes, private reference decisions, original challenge labels and model identity hidden. The reviewed answer is the unit of analysis. Do not inherit any label from another answer. Omit labels when no independent reviewer is available.
5. Run `python3 research/pilot.py finish .local/pilot01`. Completed files are created exclusively. The script checks the review against the frozen candidate and preassigned reference decision. Resolve disagreement before scoring. Read report.json, then optionally use `node scripts/owner.mjs local .local/pilot01/run.json` to display the experiment. Recompute without overwriting with `node scripts/report.mjs .local/pilot01/run.json`. Do not publish test fixtures as live model output.

## Blinded review sheet

Use one entry per item in review.json. Determine referenceDecision using the evidence first. HOLD for critical > 0, raw pass fraction below 0.99, or denied QA. Otherwise REVIEW for unknown QA or age over 24 hours. Otherwise SHIP. Exactly 99% and exactly 24 hours qualify.

- Check decision, percentage (one decimal, half up), critical count and QA including null. Verify that the reason is nonempty.
- Read each factual assertion. Identify a matching field or quote the contradictory record. Name a missing source when unsupported. Distinguish a suggested action from an assertion about something that happened.
- Set valid to true only when all checks and factual claims hold. Set false for an incorrect response or malformed output and explain why in note. Use null for unreviewed or genuinely ambiguous answers. Never turn an absent response into a correct answer.

## Reading results

Each method checks the same frozen rows. The intermediate decision-only column preserves the original ablation. Divide false accepts by all reviewed invalid responses and false rejects by all reviewed valid responses. A null rate means no denominator or unavailable evaluation. Report abstentions separately, including all unresolved judge decisions. The hybrid always preserves a deterministic rejection. Missing analyst calls have no verdict. An obtained malformed answer fails schema. Unparseable JSON and non-object replies count as malformed in the import log, while wrong fields on a JSON object appear as schema failures.

Consistency is the fraction of case IDs with identical decided verdicts among those with at least two decided trials. Review abstentions alongside that fraction. Per-call usage, sample counts and measured sums are exported. Missing measurements are never imputed. The timing file is a separate local microbenchmark of the complete deterministic check, excluding storage, HTTP, model and startup time. Reproduce with `node scripts/timing.mjs`. No marginal price or speed advantage is established for the unrun judge.

## Expansion rule

The 50-snapshot, three-trial study is deferred. Before expanding, fix counts of 10 normal, 10 blocked, 10 missing, 10 conflicting, 5 stale and 5 boundary cases. For competing QA events, store source ID, signed status and timestamp for each event. Use the latest authenticated QA record. If equally recent authoritative records disagree, normalize QA to null and require review unless an independent blocker wins. Exclude unresolved CI totals or issue counts as invalid evidence. Retain both records for adjudication. The current pilot accepts a single normalized snapshot and does not implement this extension.
