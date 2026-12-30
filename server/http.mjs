import { createHash, timingSafeEqual } from "node:crypto";
import { safe } from "../src/run.mjs";
import { verify } from "../src/verify.mjs";
import { readFileSync } from "node:fs";
export const digest = (s) => createHash("sha256").update(s).digest("hex");
const common = {
  "cache-control": "private, no-store, max-age=0",
  vary: "Authorization",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "content-security-policy":
    "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};
const response = (statusCode, data, headers = {}) => ({
  statusCode,
  headers: {
    ...common,
    "content-type": "application/json; charset=utf-8",
    ...headers,
  },
  body: typeof data === "string" ? data : JSON.stringify(data),
});
const fail = (n, error, headers) => response(n, { error }, headers);
async function authorized(header, load) {
  if (
    typeof header !== "string" ||
    header.length > 512 ||
    !/^Basic [a-z0-9+/]+=*$/i.test(header)
  )
    return false;
  const [user, password, ...rest] = Buffer.from(header.slice(6), "base64")
    .toString()
    .split(":");
  if (!safe(user) || !password || password.length < 24 || rest.length)
    return false;
  const users = await load();
  const hash = Object.hasOwn(users, user) ? users[user] : null;
  return (
    typeof hash === "string" &&
    /^[a-f0-9]{64}$/.test(hash) &&
    timingSafeEqual(Buffer.from(hash), Buffer.from(digest(password)))
  );
}
export function bundle(dir) {
  return Object.fromEntries(
    [
      ["/", "private.html", "text/html; charset=utf-8"],
      ["/app.js", "app.js", "text/javascript; charset=utf-8"],
      ["/style.css", "style.css", "text/css; charset=utf-8"],
    ].map(([url, file, type]) => [
      url,
      [readFileSync(dir + "/" + file, "utf8"), type],
    ]),
  );
}
export function createHandler({ store, load, assets }) {
  return async (event) => {
    try {
      if (!(await authorized(event.headers?.authorization, load)))
        return fail(401, "Reviewer credentials required", {
          "www-authenticate": 'Basic realm="Aegis"',
        });
      const path = event.rawPath,
        method = event.requestContext.http.method;
      if (method === "GET") {
        if (Object.hasOwn(assets, path)) {
          const [content, type] = assets[path];
          return response(200, content, { "content-type": type });
        }
        if (path === "/api/runs")
          return response(200, {
            profile: await store.profile(),
            runs: await store.list(),
          });
        const m = /^\/api\/runs\/([\w-]+)(?:\/cases\/([\w-]+))?$/.exec(path);
        if (m) {
          const run = await store.get(m[1], m[2]);
          if (!run) return fail(404, "Completed run or case not found");
          if (!m[2]) return response(200, run);
          const rows = run.rows.filter((x) => x.id === m[2]);
          return rows.length ? response(200, rows) : fail(404, "Unknown case");
        }
        return fail(404, "Resource not found");
      }
      if (method !== "POST" || path !== "/api/evaluate")
        return fail(405, "Read only. Only temporary evaluation is supported.");
      if (
        !/^application\/json(?:;|$)/i.test(event.headers["content-type"] || "")
      )
        return fail(415, "Expected application/json");
      const body = event.body ?? "";
      if (Buffer.byteLength(body) > 22000)
        return fail(413, "Request too large");
      const raw = event.isBase64Encoded
        ? Buffer.from(body, "base64").toString()
        : body;
      if (Buffer.byteLength(raw) > 16000) return fail(413, "Request too large");
      let input;
      try {
        input = JSON.parse(raw);
      } catch {
        return fail(400, "Invalid JSON");
      }
      const {
        id,
        trial = 1,
        runId = "challenge-v1",
        response: r,
      } = input ?? {};
      if (!safe(id) || !safe(runId) || !Number.isSafeInteger(trial))
        return fail(400, "Invalid run, case or trial");
      const run = await store.get(runId, id);
      const row = run?.rows.find((x) => x.id === id && x.trial === trial);
      if (!row) return fail(404, "Unknown run, case or trial");
      return response(200, verify(row.evidence, r));
    } catch {
      return fail(503, "Reviewer service unavailable. Retry later.");
    }
  };
}
