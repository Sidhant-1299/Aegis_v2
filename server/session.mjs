import { createHmac, timingSafeEqual } from "node:crypto";

// Sessions are signed with the user's stored digest, so removing a user from the
// roster ends their sessions and there is no second secret to manage.
const NAME = "__Host-aegis";
const SECONDS = 8 * 3600;
const sign = (key, text) =>
  createHmac("sha256", key).update(text).digest("base64url");

export function issue(user, key, now) {
  const value = user + "." + (Math.floor(now / 1000) + SECONDS);
  return `${NAME}=${value}.${sign(key, value)}; Path=/; Max-Age=${SECONDS}; HttpOnly; Secure; SameSite=Lax`;
}

// API Gateway payload 2.0 supplies event.cookies; the local server a Cookie header.
export function read(event) {
  const all = event.cookies ?? (event.headers?.cookie ?? "").split(";");
  const found = all.map((c) => c.trim()).find((c) => c.startsWith(NAME + "="));
  if (!found || found.length > 256) return null;
  const [user, expires, mac, ...rest] = found.slice(NAME.length + 1).split(".");
  return mac && !rest.length ? { user, expires, mac } : null;
}

export function valid({ user, expires, mac }, key, now) {
  if (!/^\d+$/.test(expires) || Number(expires) * 1000 <= now) return false;
  const good = Buffer.from(sign(key, user + "." + expires));
  const given = Buffer.from(mac);
  return good.length === given.length && timingSafeEqual(good, given);
}

export const loginPage = (error = "") =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Aegis | Sign in</title><link rel="stylesheet" href="/login.css"><main><h1>Aegis</h1><p>Release evaluation lab. Read-only access.</p>${error ? `<p role="alert">${error}</p>` : ""}<form method="post" action="/login"><label>Username<input name="user" value="guest" autocomplete="username" required></label><label>Access code<input name="password" type="password" autocomplete="current-password" required></label><button>Sign in</button></form></main></html>`;

export const loginCss = `body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f6fb;color:#152341;font:16px/1.5 system-ui,sans-serif}main{width:min(22rem,90vw);padding:2rem;background:#fff;border-radius:12px;box-shadow:0 8px 30px #15234119}h1{margin:0}label{display:block;margin:1rem 0;font-weight:600}input{display:block;width:100%;box-sizing:border-box;margin-top:.25rem;padding:.6rem;border:1px solid #c5cbe0;border-radius:8px;font:inherit}button{width:100%;padding:.7rem;border:0;border-radius:8px;background:#3d4fd1;color:#fff;font:inherit;font-weight:600;cursor:pointer}[role=alert]{color:#b3233b}`;
