import { repeated } from "../src/json.mjs";
import { createHash, timingSafeEqual } from "node:crypto";
import { safe } from "../src/run.mjs";
import { verify } from "../src/verify.mjs";
import { readFileSync } from "node:fs";
import * as session from "./session.mjs";
export const digest = (s) => createHash("sha256").update(s).digest("hex");
const common = {
  "cache-control": "private, no-store, max-age=0",
  vary: "Authorization",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "content-security-policy":
    "default-src 'none'; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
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
const hashFor = (users, user) => {
  const hash = safe(user) && Object.hasOwn(users, user) ? users[user] : null;
  return typeof hash === "string" && /^[a-f0-9]{64}$/.test(hash) ? hash : null;
};
// Returns the digest that matched, so a session is signed with that same digest.
async function matches(user, password, load) {
  if (!safe(user) || !password || password.length < 24) return null;
  const hash = hashFor(await load(), user);
  return hash &&
    timingSafeEqual(Buffer.from(hash), Buffer.from(digest(password)))
    ? hash
    : null;
}
async function authorized(event, load, now) {
  const header = event.headers?.authorization;
  if (header === undefined || header === "") {
    const cookie = session.read(event);
    if (!cookie) return false;
    const hash = hashFor(await load(), cookie.user);
    return !!hash && session.valid(cookie, hash, now);
  }
  if (
    typeof header !== "string" ||
    header.length > 512 ||
    !/^Basic [a-z0-9+/]+=*$/i.test(header)
  )
    return false;
  const [user, password, ...rest] = Buffer.from(header.slice(6), "base64")
    .toString()
    .split(":");
  return !rest.length && !!(await matches(user, password, load));
}
// Pages with a form (sign in, sign out) may post back to this site and nowhere else.
const html = {
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": common["content-security-policy"].replace(
    "form-action 'none'",
    "form-action 'self'",
  ),
};
const page = (statusCode, error) =>
  response(statusCode, session.loginPage(error), html);
// Lambda can only return text, so fonts travel as base64 and API Gateway decodes them.
const asset = ([content, type]) =>
  Buffer.isBuffer(content)
    ? {
        ...response(200, content.toString("base64"), {
          "content-type": type,
          "cache-control": "public, max-age=86400",
        }),
        isBase64Encoded: true,
      }
    : response(
        200,
        content,
        /^text\/html/.test(type) ? html : { "content-type": type },
      );
async function signIn(event, load, now) {
  const body = event.body ?? "";
  if (Buffer.byteLength(body) <= 1000) {
    const form = new URLSearchParams(
      event.isBase64Encoded ? Buffer.from(body, "base64").toString() : body,
    );
    const user = form.get("user") ?? "",
      password = form.get("password") ?? "";
    const hash = await matches(user, password, load);
    if (hash) {
      return {
        ...response(303, "", { location: "/" }),
        cookies: [session.issue(user, hash, now)],
      };
    }
  }
  return page(401, "That username and access code did not match.");
}
export function bundle(dir) {
  return Object.fromEntries(
    [
      ["/", "private.html", "text/html; charset=utf-8"],
      ["/app.js", "app.js", "text/javascript; charset=utf-8"],
      ["/style.css", "style.css", "text/css; charset=utf-8"],
      ["/fonts/host-grotesk.woff2", "fonts/host-grotesk.woff2", "font/woff2"],
      ["/fonts/martian-mono.woff2", "fonts/martian-mono.woff2", "font/woff2"],
      ["/fonts/OFL.txt", "fonts/OFL.txt", "text/plain; charset=utf-8"],
    ].map(([url, file, type]) => [
      url,
      [
        readFileSync(dir + "/" + file, type === "font/woff2" ? null : "utf8"),
        type,
      ],
    ]),
  );
}
export function createHandler({ store, load, assets, now = Date.now }) {
  return async (event) => {
    try {
      const path = event.rawPath,
        method = event.requestContext.http.method;
      // The sign-in page, its stylesheet and the open-licence fonts are the only public content.
      if (path === "/login" && method === "GET") return page(200);
      if (path === "/login" && method === "POST")
        return await signIn(event, load, now());
      if (path === "/login.css" && method === "GET")
        return response(200, session.loginCss, {
          "content-type": "text/css; charset=utf-8",
        });
      if (
        method === "GET" &&
        path.startsWith("/fonts/") &&
        Object.hasOwn(assets, path)
      )
        return asset(assets[path]);
      // Clearing the cookie needs no session, so an expired one can still sign out.
      // Browsers say where a request came from; another site may not sign the reader out.
      if (path === "/logout" && method === "POST") {
        if (event.headers?.["sec-fetch-site"] === "cross-site")
          return fail(403, "Sign out from the Aegis page.");
        return {
          ...response(303, "", { location: "/login" }),
          cookies: [session.clear],
        };
      }
      if (!(await authorized(event, load, now()))) {
        if (
          method === "GET" &&
          path === "/" &&
          event.headers?.accept?.includes("text/html")
        )
          return response(303, "", { location: "/login" });
        return fail(401, "Reviewer credentials required", {
          "www-authenticate": 'Basic realm="Aegis"',
        });
      }
      if (method === "GET") {
        if (Object.hasOwn(assets, path)) return asset(assets[path]);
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
      if (repeated(raw) !== null)
        return fail(400, "Each JSON key may appear only once");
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
