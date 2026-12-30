import { baseline } from "../src/run.mjs";
import { verify } from "../src/verify.mjs";
const run = () =>
  baseline.items.reduce(
    (n, r) => n + Number(verify(r.evidence, r.response).accepted),
    0,
  );
for (let i = 0; i < 500; i++) run();
const trials = [];
for (let i = 0; i < 101; i++) {
  const start = performance.now();
  for (let j = 0; j < 100; j++)
    if (run() !== 10) throw Error("Unexpected result");
  trials.push((performance.now() - start) / 100);
}
trials.sort((a, b) => a - b);
console.log(
  JSON.stringify(
    {
      node: process.version,
      scope:
        "20 synthetic answers per batch, full in-process verification only",
      warmup: 500,
      samples: 101,
      batchesPerSample: 100,
      medianBatchMs: trials[50],
      p95BatchMs: trials[95],
    },
    null,
    2,
  ),
);
