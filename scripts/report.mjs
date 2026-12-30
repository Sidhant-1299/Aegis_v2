import { score, baseline } from "../src/run.mjs";
import { readFileSync, writeFileSync } from "node:fs";
const file = process.argv[2];
const result = score(file ? JSON.parse(readFileSync(file, "utf8")) : baseline);
if (file) console.log(JSON.stringify(result, null, 2));
else {
  console.table(result.summary, [
    "name",
    "falseAccepts",
    "falseRejects",
    "abstentions",
    "faRate",
  ]);
  writeFileSync("results.json", JSON.stringify(result, null, 2) + "\n");
}
