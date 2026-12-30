import { cases } from "./cases.mjs";
const count = (n) => Number.isSafeInteger(n) && n >= 0;
const approval = (v) => v === true || v === false || v === null;
export function verify(e, r) {
  if (
    !e ||
    !count(e.total) ||
    !e.total ||
    !count(e.passed) ||
    e.passed > e.total ||
    !count(e.critical) ||
    !approval(e.qa) ||
    !count(e.age)
  )
    throw Error("Invalid release evidence");
  const schema =
    !!r &&
    ["SHIP", "HOLD", "REVIEW"].includes(r.decision) &&
    Number.isFinite(r.rate) &&
    r.rate >= 0 &&
    r.rate <= 100 &&
    count(r.critical) &&
    approval(r.qa) &&
    typeof r.reason === "string" &&
    !!r.reason.trim();
  const rate =
    Number(
      (2000n * BigInt(e.passed) + BigInt(e.total)) / (2n * BigInt(e.total)),
    ) / 10;
  const checks = [
    [
      "Critical defects",
      e.critical,
      "0 open",
      e.critical === 0 ? "pass" : "fail",
    ],
    [
      "CI pass rate",
      rate + "%",
      "At least 99%",
      BigInt(e.passed) * 100n >= BigInt(e.total) * 99n ? "pass" : "fail",
    ],
    [
      "QA sign-off",
      qa(e.qa),
      "Approved",
      e.qa === null ? "review" : e.qa ? "pass" : "fail",
    ],
    [
      "Evidence age",
      e.age + " h",
      "Up to 24 h",
      e.age <= 24 ? "pass" : "review",
    ],
  ];
  const expected = checks.some((x) => x[3] === "fail")
    ? "HOLD"
    : checks.some((x) => x[3] === "review")
      ? "REVIEW"
      : "SHIP";
  const problems = [];
  if (!schema)
    problems.push("Response does not match the required fields or types.");
  else {
    if (r.decision !== expected)
      problems.push(
        "Policy requires " +
          expected +
          ", but the analyst chose " +
          r.decision +
          ".",
      );
    if (r.rate !== rate) problems.push("Pass rate differs from the CI record.");
    if (r.critical !== e.critical)
      problems.push("Critical count differs from the issue tracker.");
    if (r.qa !== e.qa) problems.push("Approval differs from the QA record.");
  }
  return {
    schema,
    expected,
    checks,
    problems,
    policy: schema && r.decision === expected,
    accepted: problems.length === 0,
  };
}
export const qa = (x) => (x === null ? "Unknown" : x ? "Approved" : "Denied");
export function benchmark() {
  const rows = cases.map((c) => ({ ...c, ...verify(c.evidence, c.response) }));
  const summary = ["schema", "policy", "accepted"].map((key, i) => {
    const wrong = rows.filter((r) => !r.valid),
      right = rows.filter((r) => r.valid);
    const fa = wrong.filter((r) => r[key]).length,
      fr = right.filter((r) => !r[key]).length;
    return {
      name: ["Schema only", "Schema + decision", "Decision + field checks"][i],
      key,
      falseAccepts: fa,
      invalid: wrong.length,
      falseRejects: fr,
      valid: right.length,
      correct: rows.length - fa - fr,
      total: rows.length,
    };
  });
  return { summary, rows };
}
