import test from "node:test";
import assert from "node:assert/strict";
import { cases } from "../src/cases.mjs";
import { verify, benchmark } from "../src/verify.mjs";
import { POST } from "../app/api/evaluate/route.js";
const { evidence: e, response: r } = cases[0];
test("critical defect overrides 99.8% and QA approval", () =>
  assert.equal(verify(e, r).expected, "HOLD"));
test("a valid response can block a release", () =>
  assert.equal(
    verify(e, { ...r, decision: "HOLD", reason: "One blocker." }).accepted,
    true,
  ));
test("a stale result never overrides an explicit blocker", () =>
  assert.equal(verify({ ...e, age: 50 }, r).expected, "HOLD"));
test("unknown sign-off requests review", () =>
  assert.equal(verify({ ...e, critical: 0, qa: null }, r).expected, "REVIEW"));
test("pass rate boundary inclusive", () =>
  assert.equal(
    verify({ ...e, critical: 0, passed: 990, age: 24 }, r).expected,
    "SHIP",
  ));
test("do not round before gate", () =>
  assert.equal(
    verify({ ...e, critical: 0, passed: 9899, total: 10000 }, r).expected,
    "HOLD",
  ));
test("bad evidence is rejected", () =>
  assert.throws(() => verify({ ...e, total: 0 }, r)));
test("reject invalid response shapes", () => {
  for (const input of [
    null,
    false,
    [],
    {},
    { ...r, qa: 0 },
    { ...r, critical: -1 },
    { ...r, reason: " " },
    { ...r, rate: Infinity },
  ])
    assert.equal(verify(e, input).schema, false);
});
test("reject incorrect count even on correct action", () =>
  assert.equal(
    verify(e, { ...r, critical: 0, decision: "HOLD" }).accepted,
    false,
  ));
test("benchmark labels and known false accepts", () => {
  const { summary, rows } = benchmark();
  assert.deepEqual(
    summary.map((x) => [x.falseAccepts, x.falseRejects]),
    [
      [10, 0],
      [4, 0],
      [2, 0],
    ],
  );
  assert.deepEqual(
    rows.filter((x) => x.accepted !== x.valid).map((x) => x.id),
    ["R-259", "R-260"],
  );
});
const request = (body) =>
  new Request("http://localhost/api/evaluate", { method: "POST", body });
test("API ignores client-supplied evidence", async () => {
  const result = await POST(
    request(
      JSON.stringify({
        id: "R-241",
        response: r,
        evidence: { ...e, critical: 0 },
      }),
    ),
  );
  assert.deepEqual(await result.json(), verify(e, r));
});
test("invalid JSON returns 400", async () =>
  assert.equal((await POST(request("{"))).status, 400));
test("a repeated key returns 400", async () =>
  assert.equal(
    (
      await POST(
        request(
          '{"id":"R-241","response":{"decision":"HOLD","decision":"SHIP"}}',
        ),
      )
    ).status,
    400,
  ));
test("unknown case returns 404", async () =>
  assert.equal((await POST(request('{"id":"R-999"}'))).status, 404));
