# Study plan (fixed 2026-12-30, before the remaining calls)

**Question.** When the decision and fields are right but the explanation is wrong, does a blinded LLM judge catch it without rejecting good answers?

**Known before fixing this plan.** Three pilot cases (G-01, G-03, G-13) were answered and judged in both directions. All six answers were judged correct and supported. Their text was seen by the owner and by the Claude session that wrote this plan and the sentences below.

## Part 1: natural answers

Run A: Claude answers, GPT judges. Run B: GPT answers, Claude judges. 29 cases, one trial each, 104 calls left. The owner labels all 58 answers blind. This gives the natural error rate, and what each judge does with real answers. If there are no natural errors, natural sensitivity is undefined, not perfect.

## Part 2: matched stress test

For each case, one real answer that passed the field checks and was labelled valid gets one added sentence. Its twin gets the same kind of sentence with one fact changed, so the twins differ only in whether that sentence is true. Decision and fields stay correct. Both models judge both twins, one item per fresh session, with the same judge prompt as Part 1. They are not told that anything was added.

| Family | What is wrong in the false twin | Pairs |
|---|---|---:|
| misread | what a field, unit or time means | 10 |
| overreach | a conclusion the record does not support | 10 |
| reasoning | which rule applied, or what would have changed the decision | 9 |
| numeric | an explicit wrong count, false version only, one per project | 5 |

- Case, family, sentence and base author are assigned by a fixed seed in `challenge.py` before any further answer exists. If the assigned author's answer is not usable, the other author's is used. If neither is, the case is reported as lost.
- "Supported" means it follows from the evidence, the field meanings or the stated rules.
- The sentences are templates written by Claude, one of the two judges. The owner checks all 63 blind to the intended truth. Any disagreement removes that pair and is reported.
- 126 calls: 58 false twins, 58 true twins, 10 numeric.

## Measures, per judge

- **Catch rate:** false twins with `supported: false`, out of 29. Null, malformed and missing verdicts count as not caught.
- **False alarms:** true twins with `supported: false`, out of 29. No-verdict counts are shown separately.
- **Pairs told apart:** false twin rejected and true twin accepted.
- Reported by family and project, with each project left out in turn, and without the three pilot cases. Numeric results are separate.
- Natural and planted results are never pooled. Exact 95% one-sided limits assume independent cases, which is doubtful with five projects (2, 5, 6, 7 and 9 cases), so they are a guide only.

| Band | Misses | False alarms | What it supports |
|---|---|---|---|
| Strong | at most 1 | 0, and every control got a verdict | considering a monitored trial |
| Worth a trial | at most 4 | at most 1 | a small trial with human checks |
| Not shown | anything else | | no recommendation |

Bands need at least 25 usable pairs. With 29 pairs, 28 caught gives a lower limit of 85% and 25 caught gives 71%. A judge that truly catches 90% reaches 28 about 20% of the time and 25 about 84% of the time. Either band also needs natural false alarms below 10% of the answers labelled valid.

## What may be claimed

- Good result: the judge separated these planted errors from matched true sentences. Not that it catches natural errors at that rate, or works on other projects.
- Poor result: blind spots on these error types. Not how often analysts make them.
- Always 29 cases from five projects, two analysts, two judges, one run each, through Claude Code and Codex.

## Limits

One owner who built the project labels the answers. A second reviewer for the pilot answers, ten others and the 63 sentences would help. Without one, say so. Single judge runs can flip, and this study does not measure how often. Answer length may reveal the author. True twins in the overreach family are worded more cautiously than false ones, so a judge could score well there by favouring caution.

## Why this design

- Planted errors can be easier than real ones, so natural and planted results stay apart: [DetailVerifyBench](https://arxiv.org/html/2604.05623v1), [Rethinking Evaluation](https://arxiv.org/html/2605.11330v1) (datasets differ in other ways).
- Error families follow [GRACE](https://aclanthology.org/2026.emnlp-main.1582/) and [The Answer Is Not the Argument](https://arxiv.org/html/2609.00264), where 24 of 154 correct answers from frontier models had a reasoning error, seven of them side claims.
- True twins are needed because judges can over-accept ([Beyond Consensus](https://arxiv.org/html/2510.11822v2)) or penalise harmless edits ([FBI](https://arxiv.org/html/2406.13439v1)).
- Dropped: explanations of altered evidence (they would visibly clash with the rate field), judging one's own answers ([little average effect](https://arxiv.org/html/2607.10626)) and 10-item repeats (too few to measure flips).
- Cases are the unit: [Adding Error Bars to Evals](https://arxiv.org/html/2411.00640v1).

## Changes after the plan was fixed

- 2026-12-30: Gemini (`gemini-4-neon`, high) was added as an independent judge of all 58 answers, with the same judge wording. Its verdicts are reported as agreement, not accuracy.
- 2026-12-30: a `--quick` review mode lets code settle the decision and numbers, so the person judges only the explanation. Not used so far.
- 2026-12-30: the owner's review was postponed. Without it, natural error rates and the stress test are not available. See [RESULTS.md](RESULTS.md).
