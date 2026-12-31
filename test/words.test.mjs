import test from "node:test";
import assert from "node:assert/strict";
import { verify } from "../src/verify.mjs";
import {
  evidence,
  problems,
  proof,
  runName,
  sources,
  verdict,
} from "../src/words.mjs";
const e = { passed: 9, total: 10, critical: 0, qa: null, age: 1 };
const releases = [
  {
    repo: "a/b",
    tag: "v1",
    sources: ["https://github.com/a/b/releases/tag/v1", "javascript:alert(1)"],
  },
];
test("synthetic evidence keeps its original wording", () => {
  const { checks } = verify(e, null);
  assert.deepEqual(evidence({ evidence: e }, checks), [
    ["Critical defects", 0, "Limit · 0 open", "pass"],
    ["CI pass rate", "90%", "CI · 9/10 · At least 99%", "fail"],
    ["QA sign-off", "Unknown", "Required · Approved", "review"],
    ["Evidence age", "1 h", "Limit · Up to 24 h", "pass"],
  ]);
});
test("real evidence is never called QA sign-off, defects or tests", () => {
  for (const [qa, said] of [
    [null, "None found"],
    [true, "Approved"],
    [false, "Changes requested"],
  ]) {
    const x = { ...e, qa };
    const shown = evidence({ evidence: x, releases }, verify(x, null).checks);
    assert.equal(shown[2][0], "Code review");
    assert.equal(shown[2][1], said);
    assert.doesNotMatch(JSON.stringify(shown), /QA|defect|test/i);
    assert.equal(shown[1][1], "90%");
  }
  assert.deepEqual(
    problems({ releases }, ["Approval differs from the QA record."]),
    ["Approval differs from the code review record."],
  );
  assert.deepEqual(
    problems({ releases }, ["Critical count differs from the issue tracker."]),
    ["Open blocker issue count differs from the issue tracker."],
  );
  assert.deepEqual(problems({}, ["Approval differs from the QA record."]), [
    "Approval differs from the QA record.",
  ]);
});
test("run names say who answered and who judged", () => {
  assert.equal(
    runName({ id: "challenge-v1", source: "Synthetic" }),
    "Synthetic challenge",
  );
  assert.equal(
    runName({
      id: "real-a",
      source: "Model",
      model: "claude-opus-5-6",
      judgeModel: "gpt-6.3-astra",
    }),
    "Claude answers, GPT judges",
  );
  assert.equal(
    runName({
      id: "real-a",
      source: "Model",
      model: "claude-opus-5-6",
      judgeModel: "gpt-6.3-astra",
      secondJudgeModel: "gemini-4-neon",
    }),
    "Claude answers, GPT and Gemini judge",
  );
  assert.equal(
    runName({ id: "x1", source: "Model", model: "other", judgeModel: null }),
    "x1",
  );
});
test("only release pages on GitHub become links", () => {
  assert.deepEqual(sources({ releases }), [
    { name: "a/b v1", url: "https://github.com/a/b/releases/tag/v1" },
  ]);
  assert.deepEqual(sources({}), []);
  assert.deepEqual(
    sources({
      releases: [
        {
          repo: "a/b",
          tag: "v2",
          sources: ["https://github.com.evil.example/a"],
        },
      ],
    }),
    [{ name: "a/b v2", url: null }],
  );
});
test("the judge's verdict on the explanation is stated plainly", () => {
  const j = (supported, status = "ok") =>
    verdict({ judgment: { status, supported } });
  assert.deepEqual(j(true), ["pass", "Explanation supported"]);
  assert.deepEqual(j(false), ["fail", "Explanation not supported"]);
  assert.deepEqual(j(false, "uncertain"), [
    "fail",
    "Explanation not supported",
  ]);
  assert.deepEqual(j(null, "uncertain"), ["review", "No verdict"]);
  assert.deepEqual(j(true, "malformed"), ["review", "No verdict"]);
  assert.deepEqual(verdict({ judgment: null }), ["review", "Not judged"]);
});
test("proof links are plain GitHub check and issue pages", () => {
  const base = "https://github.com/a/b/";
  assert.deepEqual(
    proof({
      repo: "a/b",
      sources: [
        base + "releases/tag/v1",
        base + "commit/0a1b/checks",
        base + "issues?q=label%3Ablocker",
      ],
    }),
    {
      checks: base + "commit/0a1b/checks",
      issues: base + "issues?q=label%3Ablocker",
    },
  );
  assert.deepEqual(
    proof({
      repo: "a/b",
      sources: [
        "https://github.com/other/repo/issues?q=x",
        "https://github.com/a/b/../../x/y/issues?q=x",
        "https://github.com.evil.example/a/b/issues?q=x",
        "javascript:alert(1)",
      ],
    }),
    { checks: null, issues: null },
  );
  assert.deepEqual(proof({}), { checks: null, issues: null });
});
