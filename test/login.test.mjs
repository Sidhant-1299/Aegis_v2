import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { bundle, createHandler, digest } from "../server/http.mjs";
import { loginCss } from "../server/session.mjs";

function setup() {
  const code = randomBytes(32).toString("base64url");
  const users = { guest: digest(code) };
  let time = Date.parse("2026-12-30T12:00:00Z");
  const handler = createHandler({
    store: { list: async () => [], profile: async () => ({}) },
    load: async () => users,
    assets: { "/": ["private", "text/html"] },
    now: () => time,
  });
  const call = (
    path,
    { method = "GET", body = "", headers = {}, ...rest } = {},
  ) =>
    handler({
      rawPath: path,
      headers,
      body,
      requestContext: { http: { method } },
      ...rest,
    });
  const form = (user, password, extra = {}) =>
    call("/login", {
      method: "POST",
      body: new URLSearchParams({ user, password }).toString(),
      headers: { "content-type": "application/x-www-form-urlencoded" },
      ...extra,
    });
  const session = async () =>
    (await form("guest", code)).cookies[0].split(";")[0];
  return { code, users, call, form, session, advance: (ms) => (time += ms) };
}

test("a browser without a session is sent to a public sign-in page", async () => {
  const { call } = setup();
  const root = await call("/", { headers: { accept: "text/html,*/*" } });
  assert.equal(root.statusCode, 303);
  assert.equal(root.headers.location, "/login");
  const page = await call("/login");
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /<form method="post">/);
  assert.match(page.headers["content-security-policy"], /form-action 'self'/);
  assert.equal((await call("/login.css")).statusCode, 200);
});

test("the right access code sets a locked-down session cookie that opens the app", async () => {
  const { code, call, form } = setup();
  const res = await form("guest", code);
  assert.equal(res.statusCode, 303);
  assert.equal(res.headers.location, "/");
  assert.match(
    res.cookies[0],
    /^__Host-aegis=.+; Path=\/; Max-Age=28800; HttpOnly; Secure; SameSite=Lax$/,
  );
  const cookie = res.cookies[0].split(";")[0];
  // API Gateway payload 2.0 passes cookies separately; the local server passes a header.
  assert.equal((await call("/", { cookies: [cookie] })).statusCode, 200);
  assert.equal(
    (await call("/api/runs", { headers: { cookie } })).statusCode,
    200,
  );
});

test("base64 form bodies are accepted", async () => {
  const { code, form } = setup();
  const body = Buffer.from(
    new URLSearchParams({ user: "guest", password: code }).toString(),
  ).toString("base64");
  assert.equal(
    (await form("x", "y", { body, isBase64Encoded: true })).statusCode,
    303,
  );
});

test("wrong, oversized and unknown credentials get no cookie", async () => {
  const { code, form } = setup();
  for (const res of [
    await form("guest", "x".repeat(43)),
    await form("nobody", code),
    await form("__proto__", code),
    await form("guest", "x".repeat(2000)),
  ]) {
    assert.equal(res.statusCode, 401);
    assert.equal(res.cookies, undefined);
  }
});

test("sessions expire, can be revoked and cannot be edited", async () => {
  const { users, call, session, advance } = setup();
  const cookie = await session();
  const open = async (c) => (await call("/", { cookies: [c] })).statusCode;
  assert.equal(
    await open(cookie.replace(/.$/, (x) => (x === "A" ? "B" : "A"))),
    401,
  );
  assert.equal(await open(cookie.replace("guest", "admin")), 401);
  assert.equal(
    await open(cookie.replace(/\.(\d+)\./, (_, n) => `.${Number(n) + 9999}.`)),
    401,
  );
  advance(8 * 3600 * 1000 + 1000);
  assert.equal(await open(cookie), 401);
  const fresh = await session();
  assert.equal(await open(fresh), 200);
  delete users.guest;
  assert.equal(await open(fresh), 401);
});

test("an old code cannot get a session signed with a replacement digest", async () => {
  const old = randomBytes(32).toString("base64url");
  const next = digest(randomBytes(32).toString("base64url"));
  let reads = 0;
  const handler = createHandler({
    store: {},
    assets: { "/": ["private", "text/html"] },
    load: async () => ({ guest: reads++ ? next : digest(old) }),
  });
  const call = (path, method, extra) =>
    handler({
      rawPath: path,
      headers: {},
      requestContext: { http: { method } },
      ...extra,
    });
  const body = new URLSearchParams({ user: "guest", password: old }).toString();
  const res = await call("/login", "POST", { body });
  assert.equal(reads, 1);
  const cookie = res.cookies[0].split(";")[0];
  assert.equal((await call("/", "GET", { cookies: [cookie] })).statusCode, 401);
});

test("signing out clears the cookie, and only a POST does it", async () => {
  const { call, session } = setup();
  const cookie = await session();
  for (const cookies of [[cookie], []]) {
    const res = await call("/logout", { method: "POST", cookies });
    assert.equal(res.statusCode, 303);
    assert.equal(res.headers.location, "/login");
    assert.deepEqual(res.cookies, [
      "__Host-aegis=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax",
    ]);
  }
  const forced = await call("/logout", {
    method: "POST",
    headers: { "sec-fetch-site": "cross-site" },
  });
  assert.equal(forced.statusCode, 403);
  assert.equal(forced.cookies, undefined);
  const get = await call("/logout", { cookies: [cookie] });
  assert.equal(get.statusCode, 404);
  assert.equal(get.cookies, undefined);
  // What the browser holds afterwards no longer opens the app.
  assert.equal(
    (await call("/", { cookies: ["__Host-aegis="] })).statusCode,
    401,
  );
});

test("the app page may post its sign-out form to this site only", async () => {
  const { call, session } = setup();
  const res = await call("/", { cookies: [await session()] });
  assert.match(res.headers["content-security-policy"], /form-action 'self'/);
  const api = await call("/api/runs", { cookies: [await session()] });
  assert.match(api.headers["content-security-policy"], /form-action 'none'/);
});

test("fonts are public, same-origin and survive Lambda as base64", async (t) => {
  const dir = mkdtempSync(tmpdir() + "/aegis-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(dir + "/fonts");
  for (const f of ["private.html", "app.js", "style.css"])
    writeFileSync(dir + "/" + f, "private");
  let size = 0;
  for (const f of ["host-grotesk.woff2", "martian-mono.woff2", "OFL.txt"]) {
    const data = readFileSync("app/fonts/" + f);
    if (f.endsWith("woff2")) size += data.length;
    writeFileSync(dir + "/fonts/" + f, data);
  }
  assert.ok(size < 150000, "fonts together stay under 150 KB");
  const handler = createHandler({
    store: {},
    load: async () => ({}),
    assets: bundle(dir),
  });
  const get = (path) =>
    handler({
      rawPath: path,
      headers: {},
      requestContext: { http: { method: "GET" } },
    });
  const font = await get("/fonts/host-grotesk.woff2");
  assert.equal(font.statusCode, 200);
  assert.equal(font.isBase64Encoded, true);
  assert.equal(font.headers["content-type"], "font/woff2");
  assert.match(font.headers["content-security-policy"], /font-src 'self'/);
  assert.deepEqual(
    Buffer.from(font.body, "base64"),
    readFileSync("app/fonts/host-grotesk.woff2"),
  );
  const licence = await get("/fonts/OFL.txt");
  assert.match(licence.body, /SIL OPEN FONT LICENSE/i);
  assert.equal(licence.isBase64Encoded, undefined);
  for (const p of ["/fonts/../app.js", "/fonts/nope.woff2", "/style.css"])
    assert.equal((await get(p)).statusCode, 401);
});

test("the sign-in page uses the same colours as the app", () => {
  const css = readFileSync("app/style.css", "utf8");
  for (const [line] of loginCss.matchAll(/--[a-z]+: [^;]+;/g))
    assert.ok(css.includes(line), line);
});
