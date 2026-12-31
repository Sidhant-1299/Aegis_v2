# Results: real releases, three models (December 30, 2026)

**Question.** When an AI analyst gets a release decision and its numbers right, is its explanation right too, and do other models agree about that?

**Setup.** 29 distinct cases from public GitHub releases of five projects. Claude (`claude-opus-5-6`) and GPT (`gpt-6.3-astra`) each answered all 29 and judged the other's answers. Gemini (`gemini-4-neon`, high thinking) then judged all 58. It wrote none of them. Every item was a separate request with no tools, and no judge was told who wrote the answer.

| | Claude's answers | GPT's answers |
|---|---:|---:|
| Decision and numbers correct (checked by code) | 29 of 29 | 29 of 29 |
| Explanations questioned by the first judge | 1 (GPT) | 0 (Claude) |
| Explanations questioned by Gemini | 0 | 1 |
| Judges agree on the explanation | 28 of 29 | 28 of 29 |

Both disagreements are about loose wording, not the decision:

- **G-18:** "no open issues carry the blocker label". GPT objected that the count covers only issues open at publish time.
- **G-06:** "no critical issues were reported". Gemini objected that issues may have been reported and closed earlier.

## What this shows

On these small, clearly defined records, both models followed the written policy every time, and the judges rarely disagreed about the explanations.

## What it does not show

- **No person has reviewed the answers.** Error rates, catch rates and which judge was right in the two disagreements are unknown. Agreement between models is not accuracy.
- These are 29 cases with two analysts, not 58 independent cases. Five projects say little about others.
- The task is easy: five numbers and a written rule. It does not test messy or conflicting evidence.
- One run each. Repeat runs could differ.
- The evidence uses stand-ins: CI jobs, not tests; code review, not QA; blocker labels as they are today.
- Three pilot cases were seen by the owner before the rest were run. Claude's answers tend to be longer, so a judge might guess the author.

## Changes from the plan

- Gemini was added after [the plan](STUDY_PLAN.md) was fixed, and after the first judges had finished. It went through the bare API. The other two went through Claude Code and Codex.
- The owner's blind review of all 58 answers was not done, so the plan's natural error rate could not be measured.
- The stress test with planted errors was built and tested with fake models but not run. It needs human-approved answers.

## Calls

Both runs are published on the private site as `claude-gpt-1` and `gpt-claude-1`. None of the 58 stored answers repeats a JSON key; `pilot.py` would keep the last value without a warning, while the site now rejects it.

116 calls through Claude Code and Codex and 58 to Gemini, all usable. None was contaminated or resent by our code. Codex reconnected by itself after a rate limit in three calls, so their timing is inflated. Gemini used 36,419 input and 60,221 output tokens, about US$1 at list price.
