import test from "node:test";
import assert from "node:assert/strict";
import { baseline, score } from "../src/run.mjs";
import {
  align,
  choosePair,
  finding,
  hasSecond,
  judges,
  overall,
  names,
  notable,
  outcome,
  select,
  tally,
} from "../src/facts.mjs";

const meta = {
  ...baseline.meta,
  source: "Model",
  dataset: "github-releases",
  prompt: "analyst-2",
};
const A = { ...meta, id: "a", model: "claude-x", judgeModel: "gpt-y" };
const B = { ...meta, id: "b", model: "gpt-y", judgeModel: "claude-x" };
const good = {
  decision: "SHIP",
  rate: 100,
  critical: 0,
  qa: true,
  reason: "Fine.",
};
// Each entry is [label, judge's support verdict].
const run = (meta, list) =>
  score({
    meta,
    items: list.map(([valid, supported, extra], i) => ({
      id: "G-" + i,
      trial: 1,
      name: "case " + i,
      kind: "GitHub release",
      releases: [{ repo: "o/p" + (i % 2), tag: "v" + i }],
      evidence: { passed: 5, total: 5, critical: 0, qa: true, age: 1 },
      status: "ok",
      response: good,
      valid,
      judgment:
        supported === undefined
          ? null
          : { status: "ok", correct: true, supported, reason: "Because." },
      ...extra,
    })),
  });
const text = (...runs) => {
  const f = finding(runs);
  return [...f.answer, ...f.context, f.unknown].filter(Boolean).join(" ");
};

test("a verdict is only called a miss against a label", () => {
  const { rows } = run(A, [
    [true, true],
    [true, false],
    [false, true],
    [false, false],
    [null, true],
    [false, undefined],
  ]);
  assert.deepEqual(
    rows.map((x) => outcome(x)),
    ["agreed", "alarm", "missed", "caught", "unlabelled", "silent"],
  );
  assert.equal(outcome(null), "absent");
});

test("two runs report each judge separately and never add the cases up", () => {
  const a = run(A, [
      [true, true],
      [false, true],
      [false, false],
      [true, false],
    ]),
    b = run(B, [
      [true, true],
      [true, true],
      [false, false],
      [true, true],
    ]);
  const said = text(a, b);
  assert.match(
    said,
    /on the same 4 release cases\. Both followed the policy every time/,
  );
  assert.match(said, /labelled 3 answers wrong\..*had passed all 3\./);
  assert.match(
    said,
    /GPT, as judge, rejected 1 of 2 wrong answers from Claude and 1 of 2 right ones/,
  );
  assert.match(
    said,
    /Claude, as judge, rejected the 1 wrong answer from GPT and none of 3 right ones/,
  );
  assert.doesNotMatch(said, /8 |%|catch|caught/);
  assert.match(finding([a, b]).caution, /3 wrong answers are too few/);
});

test("no wrong answers means the judge is untested, not perfect", () => {
  const said = text(
    run(A, [
      [true, true],
      [true, false],
    ]),
  );
  assert.match(said, /cannot show it\. No answer is labelled wrong/);
  assert.match(said, /rejected 1 of 2 right answers/);
  assert.equal(finding([run(A, [[true, true]])]).caution, null);
  const mixed = text(run(A, [[false, false]]), run(B, [[true, true]]));
  assert.match(
    mixed,
    /No answer from GPT is labelled wrong.*It rejected none of 1 right/,
  );
});

test("missing labels and verdicts are said aloud", () => {
  assert.match(
    text(
      run(A, [
        [true, true],
        [null, true],
      ]),
    ),
    /has labelled 1 answer\. 1 has no label yet/,
  );
  assert.match(
    text(
      run(A, [
        [false, undefined],
        [false, false],
      ]),
    ),
    /rejected 1 of 2 wrong answers from Claude, and gave no verdict on 1 of the wrong ones/,
  );
  assert.match(text(run(A, [[false, undefined]])), /No judge read the answers/);
});

test("without any label the page counts opinions and claims no error rate", () => {
  const second = (supported, status = "ok") => ({
    secondJudgment: { status, correct: true, supported, reason: "x" },
  });
  const S = { secondJudgeModel: "gemini-4-neon" };
  const a = run({ ...A, ...S }, [
      [null, true, second(true)],
      [null, false, second(true)],
      [null, false, second(null, "malformed")],
    ]),
    b = run({ ...B, ...S }, [
      [null, true, second(true)],
      [null, true, second(false)],
      [null, true, second(false)],
    ]);
  const said = text(a, b);
  assert.match(
    said,
    /GPT questioned 2 of 3 explanations from Claude\. Claude questioned 0 of 3/,
  );
  assert.match(
    said,
    /Gemini questioned 0 of 2 from Claude and 2 of 3 from GPT/,
  );
  assert.match(
    said,
    /agreed with GPT on 1 of 2 explanations from Claude and with Claude on 1 of 3/,
  );
  assert.match(said, /code checks passed 3 of 3 answers from Claude/);
  assert.match(
    said,
    /No person has reviewed these answers, so error rates and catch rates are unknown/,
  );
  assert.doesNotMatch(said, /wrong|right|%/);
  assert.deepEqual(a.rows.map(judges), ["agree", "disagree", null]);
  assert.deepEqual(
    select(align([a, b]), { show: "split" }).map((x) => x.id),
    ["G-1", "G-2"],
  );
  assert.equal(
    overall({ status: "uncertain", correct: null, supported: true }),
    null,
  );
  // Runs without the extra judge never mention one.
  const plain = run(A, [[null, true]]);
  assert.equal(hasSecond([plain]), false);
  assert.doesNotMatch(text(plain), /independent|Gemini/);
});

test("timeouts and malformed answers are not counted as following the policy", () => {
  const r = run(A, [
    [null, undefined, { status: "timeout", response: null }],
    [false, false, { response: { decision: "GO" } }],
    [true, true],
  ]);
  const t = tally(r);
  assert.deepEqual(
    [t.unanswered, t.malformed, t.policy, t.fields],
    [1, 1, 1, 1],
  );
  assert.match(
    text(r),
    /Claude followed the policy in 1 of 2 answers and gave no answer 1 time and an unreadable answer 1 time/,
  );
});

test("the synthetic run speaks only about the rules", () => {
  const said = finding([score(baseline)]);
  assert.match(said.answer.join(" "), /^2 of 12 wrong answers pass every rule/);
  assert.match(
    said.context.join(" "),
    /No model was tested\..*accepts 10 of the 12\..*accepts 4\..*accepts 2\./,
  );
});

test("the pair is two runs with swapped roles on the same data", () => {
  const old = { ...A, id: "pilot", time: "2025-01-01T00:00:00Z" };
  assert.deepEqual(choosePair([baseline.meta, B, old, A]), ["a", "b"]);
  assert.deepEqual(choosePair([baseline.meta, B]), ["b"]);
  assert.deepEqual(choosePair([baseline.meta]), []);
  assert.deepEqual(choosePair([A, { ...B, dataset: "other" }]).length, 1);
});

test("runs are only aligned when they saw the same evidence", () => {
  const a = run(A, [
      [true, true],
      [true, true],
    ]),
    b = run(B, [[true, true]]);
  const out = align([a, b]);
  assert.equal(out.length, 2);
  assert.equal(out[1].cells[1], null);
  b.rows[0].evidence = { ...b.rows[0].evidence, age: 9 };
  assert.throws(() => align([a, b]), /same evidence/);
});

test("names fall back to model ids when two brands clash", () => {
  const twin = { meta: { ...A, model: "claude-x", judgeModel: "claude-z" } },
    other = { meta: { ...A, model: "claude-z", judgeModel: "claude-x" } };
  assert.deepEqual(
    names([twin, other]).map((x) => x.model),
    ["claude-x", "claude-z"],
  );
});

test("filters, search and the most telling case first", () => {
  const a = run(A, [
    [true, true],
    [false, false],
    [true, false],
    [false, true, { response: { ...good, reason: "Signed off by OPS-1." } }],
  ]);
  const entries = align([a]);
  const ids = (q) => select(entries, q).map((x) => x.id);
  assert.deepEqual(ids({}), ["G-0", "G-1", "G-2", "G-3"]);
  assert.deepEqual(ids({ show: "disagree" }), ["G-2", "G-3"]);
  assert.deepEqual(ids({ show: "wrong", project: "p1" }), ["G-1", "G-3"]);
  assert.deepEqual(ids({ q: "ops-1 signed" }), ["G-3"]);
  assert.deepEqual(ids({ show: "constructor" }), ["G-0", "G-1", "G-2", "G-3"]);
  assert.deepEqual(
    notable(entries).map((x) => x.kind),
    ["missed", "alarm", "caught"],
  );
});
