import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { disk } from "../server/store.mjs";
import { createHandler, digest } from "../server/http.mjs";
import { baseline, score } from "../src/run.mjs";
const setup = async (t) => {
  const dir = await mkdtemp(tmpdir() + "/aegis-");
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = disk(dir);
  await store.put(baseline);
  const token = randomBytes(32).toString("hex");
  const auth = "Basic " + Buffer.from("demo:" + token).toString("base64");
  const users = { demo: digest(token) };
  const handler = createHandler({
    store,
    load: async () => users,
    assets: { "/": ["private", "text/html"] },
  });
  const call = (path, method = "GET", body = "", authorization = auth) =>
    handler({
      rawPath: path,
      headers: { authorization, "content-type": "application/json" },
      body,
      requestContext: { http: { method } },
    });
  return { store, dir, users, call };
};
test("no anonymous content or caching, including direct assets, download and API", async (t) => {
  const { call, users } = await setup(t);
  for (const p of [
    "/",
    "/style.css",
    "/app.js",
    "/results.json",
    "/api/runs",
    "/api/runs/challenge-v1",
    "/api/runs/challenge-v1/cases/R-241",
    "/api/evaluate",
  ]) {
    for (const auth of ["", "Basic invalid"]) {
      const r = await call(
        p,
        p.endsWith("evaluate") ? "POST" : "GET",
        "",
        auth,
      );
      assert.equal(r.statusCode, 401);
      assert.match(r.headers["cache-control"], /no-store/);
    }
  }
  assert.equal((await call("/")).statusCode, 200);
  delete users.demo;
  assert.equal((await call("/")).statusCode, 401);
});
test("trusted record, immutable results, bounded checks, error paths", async (t) => {
  const { call } = await setup(t),
    url = "/api/runs/challenge-v1",
    path = "/api/evaluate";
  const before = await call(url),
    c = baseline.items[0];
  assert.equal(JSON.parse((await call(url + "/cases/R-241")).body)[0].id, c.id);
  const check = async (response) =>
    JSON.parse(
      (
        await call(
          path,
          "POST",
          JSON.stringify({
            id: c.id,
            response,
            evidence: { ...c.evidence, critical: 0 },
          }),
        )
      ).body,
    );
  assert.equal((await check(c.response)).expected, "HOLD");
  assert.equal(
    (await check({ ...c.response, decision: "HOLD", reason: "One blocker" }))
      .accepted,
    true,
  );
  assert.equal((await call(path, "POST", "{")).statusCode, 400);
  const twice =
    '{"id":"R-241","response":{"decision":"HOLD","decision":"SHIP"}}';
  assert.equal((await call(path, "POST", twice)).statusCode, 400);
  assert.equal((await call(path, "POST", " ".repeat(16001))).statusCode, 413);
  assert.equal((await call(url, "POST")).statusCode, 405);
  assert.equal((await call(url + "/cases/unknown")).statusCode, 404);
  assert.deepEqual(await call(url), before);
});
test("atomic local publication survives reopening, duplicates refused", async (t) => {
  const { store, dir } = await setup(t);
  await assert.rejects(store.put(baseline), { code: "EEXIST" });
  assert.equal((await disk(dir).list()).length, 1);
  assert.deepEqual(await disk(dir).get(baseline.meta.id), score(baseline));
});
test("distinct snapshots, deterministic failures and judge abstentions", () => {
  const r = score(baseline);
  assert.equal(r.distinct, 12);
  assert.deepEqual(
    r.summary.map((s) => s.abstentions),
    [0, 0, 0, 20, 10],
  );
  assert.deepEqual(
    r.summary.map((s) => s.faRate),
    [10 / 12, 4 / 12, 2 / 12, null, null],
  );
  assert.deepEqual(
    r.summary.map((s) => s.falseRejects),
    [0, 0, 0, 0, 0],
  );
});
test("hybrid never overrides a block, uses support, excludes unknown labels", () => {
  const judgment = { status: "ok", correct: true, supported: true };
  const a = { ...baseline.items[0], valid: null, judgment },
    b = { ...baseline.items[18], judgment: { ...judgment, supported: false } };
  const result = score({
    meta: baseline.meta,
    items: [a, b, { ...b, trial: 2, judgment }],
  });
  assert.equal(result.rows[0].judge, true);
  assert.deepEqual(
    result.rows.map((x) => x.hybrid),
    [false, false, true],
  );
  assert.equal(result.unreviewed, 1);
  assert.equal(result.summary[4].invalid, 2);
  assert.equal(result.summary[4].consistent, 0);
  assert.equal(result.summary[4].repeated, 1);
  assert.throws(() => score({ meta: baseline.meta, items: [a, a] }));
});
test("hybrid keeps a clear support verdict when the judge is unsure about correctness", () => {
  const { response, evidence } = baseline.items[18];
  const row = (supported, status) =>
    score({
      meta: baseline.meta,
      items: [
        {
          ...baseline.items[18],
          response,
          evidence,
          judgment: { status, correct: null, supported },
        },
      ],
    }).rows[0];
  assert.equal(row(false, "uncertain").hybrid, false);
  assert.equal(row(true, "uncertain").hybrid, true);
  assert.equal(row(null, "uncertain").hybrid, null);
  assert.equal(row(false, "uncertain").judge, null);
  assert.equal(row(false, "malformed").hybrid, null);
});
test("DynamoDB command simulation hides interrupted writes and prevents replacement", async () => {
  const { dynamo } = await import("../server/store.mjs");
  const table = new Map(),
    key = (i) => i.pk.S + "|" + i.sk.S;
  let interrupt = true;
  const store = dynamo(
    {
      async send({ input: i }) {
        if (i.Key) return { Item: table.get(key(i.Key)) };
        if (i.KeyConditionExpression) {
          const v = i.ExpressionAttributeValues;
          return {
            Items: [...table.values()].filter(
              (x) => x.pk.S === v[":p"].S && x.sk.S.startsWith(v[":s"].S),
            ),
          };
        }
        const batch = i.Item ? [i] : i.TransactItems.map((x) => x.Put);
        for (const p of batch) {
          assert.equal(p.ConditionExpression, "attribute_not_exists(pk)");
          if (interrupt && p.Item.sk.S.startsWith("CASE#R-245"))
            throw Error("interrupted");
          if (table.has(key(p.Item)))
            throw Object.assign(Error("duplicate"), {
              name: "ConditionalCheckFailedException",
            });
        }
        for (const p of batch) table.set(key(p.Item), p.Item);
      },
    },
    "mock",
  );
  await assert.rejects(
    store.put({ ...baseline, meta: { ...baseline.meta, id: "partial" } }),
    /interrupted/,
  );
  assert.equal(await store.get("partial"), null);
  assert.deepEqual(await store.list(), []);
  interrupt = false;
  await store.put(baseline);
  assert.deepEqual(await store.get(baseline.meta.id), score(baseline));
  assert.equal((await store.get(baseline.meta.id, "R-241")).rows.length, 1);
  assert.equal((await store.profile()).id, "release-01");
  await assert.rejects(store.put(baseline), /duplicate/);
  assert.equal((await store.list()).length, 1);
});
