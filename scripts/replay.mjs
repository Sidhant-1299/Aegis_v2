// Pipe evidence to a model separately. Never put labels into its prompt.
import { cases } from "../src/cases.mjs";
import { verify } from "../src/verify.mjs";
import { readFileSync } from "node:fs";
const file = process.argv[2];
if (!file) {
  const instruction =
    "Return an array of {id,response:{decision,rate,critical,qa,reason}}. Use HOLD if any critical issue is open, passed / total < 0.99, or qa is false. Otherwise use REVIEW for qa null or age > 24 hours, else SHIP. Report the pass percentage rounded to one decimal, repeat critical and qa values and explain the decision using only the evidence. Output plain JSON.";
  console.log(
    JSON.stringify(
      {
        instruction,
        items: cases.map(({ id, evidence }) => ({ id, evidence })),
      },
      null,
      2,
    ),
  );
} else {
  const data = JSON.parse(readFileSync(file, "utf8"));
  if (
    !Array.isArray(data) ||
    data.length !== cases.length ||
    new Set(data.map((x) => x.id)).size !== cases.length
  )
    throw Error("Provide exactly one response per case.");
  const result = cases.map(({ id, evidence }) => {
    const item = data.find((x) => x.id === id);
    if (!item) throw Error("Missing " + id);
    return { id, response: item.response, ...verify(evidence, item.response) };
  });
  console.log(
    JSON.stringify(
      {
        structuredPasses: result.filter((r) => r.accepted).length,
        total: result.length,
        manualProseReviewRequired: true,
        result,
      },
      null,
      2,
    ),
  );
}
