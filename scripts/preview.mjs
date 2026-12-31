// Local look at finished runs without signing in. Loopback only, no AWS.
// npm run demo && node scripts/preview.mjs .local/publish/claude-gpt-1/publish.json .local/publish/gpt-claude-1/publish.json
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { bundle, createHandler, digest } from "../server/http.mjs";
import { baseline, profile, score } from "../src/run.mjs";
const runs = [
  ...process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, "utf8"))),
  baseline,
].map(score);
const token = "local-preview-only-000000000";
const basic = "Basic " + Buffer.from("preview:" + token).toString("base64");
const handler = createHandler({
  assets: bundle("dist"),
  load: async () => ({ preview: digest(token) }),
  store: {
    profile: async () => profile,
    list: async () =>
      runs.map((r) => ({
        ...r.meta,
        count: r.rows.length,
        summary: r.summary,
      })),
    get: async (id) => runs.find((r) => r.meta.id === id) ?? null,
  },
});
createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const path = req.url.split("?")[0];
  const headers = /^\/log(in|out)/.test(path)
    ? req.headers
    : { ...req.headers, authorization: basic };
  const r = await handler({
    rawPath: path,
    headers,
    body,
    requestContext: { http: { method: req.method } },
  });
  res
    .writeHead(
      r.statusCode,
      r.cookies ? { ...r.headers, "set-cookie": r.cookies } : r.headers,
    )
    .end(r.isBase64Encoded ? Buffer.from(r.body, "base64") : r.body);
}).listen(4180, "127.0.0.1", () =>
  console.log("Preview on http://127.0.0.1:4180"),
);
