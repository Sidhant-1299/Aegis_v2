# Aegis

**Can you trust an AI to approve a software release?**

Before a team ships new software, someone has to decide: is it ready? Imagine asking an AI. It reads the test results, says SHIP, and gives a sensible-sounding reason. Aegis checks whether that answer holds up.

It asks two separate questions:

1. **Did the AI follow the rules and copy the facts correctly?** Plain code checks this.
2. **Is its explanation backed by the evidence?** Code can't read an explanation, so other AI models judge it.

![The Aegis home page. A Prometheus release goes to Claude and GPT, then through the rules and two judges each. The judges disagree about GPT's explanation.](docs/home.png)

Aegis only reviews advice. It never deploys anything.

## What happened with real releases

I took 37 public GitHub releases from Prometheus, Airflow, pandas, Grafana and Vite. Some had identical evidence, which left 29 different cases. Claude and GPT each answered all 29, then judged each other's answers. Gemini, which wrote none of them, judged all 58.

| | Claude's answers | GPT's answers |
| --- | ---: | ---: |
| Right decision and numbers, checked by code | 29 of 29 | 29 of 29 |
| Explanations accepted by the other model | 28 of 29 | 29 of 29 |
| Explanations accepted by Gemini | 29 of 29 | 28 of 29 |

The judges split on two explanations, both over loose wording. In one, GPT wrote "no critical issues were reported". Claude accepted that. Gemini didn't, because the record only shows that none were *open*. Some could have been reported and closed earlier.

**What this doesn't prove:** no person has reviewed these answers yet, so I can't say how often the models or the judges are wrong. Models agreeing with each other is not the same as being right. The cases were also fairly easy: five facts and a written rule. [The full results and limits](research/RESULTS.md) and [the study plan](research/STUDY_PLAN.md) have the rest.

## Why code alone isn't enough

I also wrote 20 made-up answers, 12 of them wrong on purpose, and added the checks one at a time:

| Check | Wrong answers that still got through |
| --- | ---: |
| Is the format valid? | 10 of 12 |
| Does the decision also follow the rules? | 4 of 12 |
| Do the reported numbers also match the record? | 2 of 12 |

The checks never rejected a good answer. The last two wrong answers have the right decision and the right numbers, but the explanation is false. One says QA rejected a build that QA had approved. No rule reads that sentence, which is why Aegis adds judges. No model has judged these made-up answers yet.

## The rules

| Evidence | Needed to ship | Otherwise |
| --- | --- | --- |
| Open blocker issues | None | HOLD |
| CI jobs passed | At least 99% | HOLD |
| Review | Approved | HOLD if changes were requested, REVIEW if nothing was found |
| Age of the results | 24 hours or less | REVIEW |

HOLD beats REVIEW. For the real releases these are stand-ins for what a company would track. For example, code review stands in for QA sign-off.

## Try it

The quickest way is to download [Aegis_v2.html](Aegis_v2.html) and open it in a browser. It works offline and contains the made-up challenge.

To run the code you need Node 24, Python 3.11 or later and zip. You don't need a cloud account or an API key.

```bash
npm ci
npm test             # app and server tests
npm run research     # research tests, no model calls
npm run demo         # builds dist/index.html
```

The real results are on a private site on AWS, behind a guest sign-in, until January 17, 2027. It is set to shut itself down that night.

## Find your way around

| Folder | What's there |
| --- | --- |
| `src/` | The rules, the scoring and the interface |
| [`server/`](server/README.md) | Sign-in, the read-only API and how to run it locally |
| [`research/`](research/README.md) | How the models were asked and judged, and the evidence they saw |
| [`infra/`](infra/README.md) | Terraform for AWS, with costs and teardown |
| [`Aegis_Research_Brief_v2.pdf`](Aegis_Research_Brief_v2.pdf) | A one-page brief on the made-up challenge, written before the real runs |
| `AGENTS.md` | Working notes and status for AI coding agents |

## Still to do

- Have a person review the 58 answers. Until then, error rates are unknown.
- Run the stress test, which plants errors in good explanations to see which ones the judges catch. It's built but hasn't been run.
- Test in Safari and Firefox. So far I've only used Chrome.

This is an independent prototype, built with AI coding assistance. It uses public GitHub data and made-up examples, with no company records.
