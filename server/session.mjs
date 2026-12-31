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

// The browser drops the cookie. The signature itself stays valid until it expires or the user is removed.
export const clear = `${NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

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

const logo = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21V9a6 6 0 0 1 6-6h12v12a6 6 0 0 1-6 6Z"/><path class="in" d="M8 16V8h8v8Z"/></svg>`;
export const loginPage = (error = "") =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in | Aegis</title><link rel="stylesheet" href="/login.css"><body><header>${logo}Aegis</header><main><section><h1><span>Can you trust an AI</span> to approve a release?</h1><p>Aegis compares each answer with a fixed policy and the release record. Sign in to read the cases. Access is read-only.</p></section><form method="post"><h2>Sign in</h2>${error ? `<p role="alert" id="error">${error}</p>` : ""}<label>Username<input name="user" value="guest" autocomplete="username" autocapitalize="none" spellcheck="false" required></label><label>Access code<input name="password" type="password" autocomplete="current-password" required${error ? ` aria-invalid="true" aria-describedby="error" autofocus` : ""}></label><button>Sign in</button></form></main></body></html>`;

// The app's stylesheet needs a session, so this page carries its own copy of the same tokens (checked in tests).
export const loginCss = `
@font-face{font-family:"Host Grotesk";src:url("/fonts/host-grotesk.woff2") format("woff2");font-weight:300 800;font-display:swap}
:root{color-scheme:dark;
  --paper: #000;
  --sheet: #0d0d0f;
  --ink: #f5f5f6;
  --soft: #a2a2aa;
  --rule: #232327;
  --edge: #5d5d67;
  --accent: #74a7ff;
  --HOLD: #ff8a4c;
}
*{box-sizing:border-box}
html{background:var(--paper)}
body{min-height:100vh;margin:0;color:var(--ink);font:400 1rem/1.55 "Host Grotesk","Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased;
  background:
    radial-gradient(60rem 32rem at 82% 108%,#dc241366,transparent 70%),
    radial-gradient(46rem 30rem at 12% 112%,#6a45ff5c,transparent 70%),
    radial-gradient(50rem 26rem at 48% 118%,#17806a80,transparent 70%),
    repeating-linear-gradient(90deg,transparent 0 58px,#ffffff0d 58px 59px,#00000080 59px 72px)}
header,main{max-width:77rem;margin-inline:auto;padding-inline:clamp(1rem,.2rem + 3vw,2.5rem)}
header{display:flex;align-items:center;gap:.55rem;min-height:4rem;font-size:1.1875rem;font-weight:500;letter-spacing:-.03em}
svg{width:1.375rem;fill:none;stroke:currentColor;stroke-width:1.7}
.in{fill:var(--accent);stroke:none}
main{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:2.5rem clamp(2rem,6vw,6rem);align-items:center;padding-block:clamp(1.5rem,14vh,10rem) 4rem}
h1,h2,p{margin:0}
h1,h2{font-weight:300;letter-spacing:-.038em}
h1{font-size:clamp(2.375rem,1.45rem + 3.7vw,4.25rem);line-height:1.03;text-wrap:balance}
h1 span{display:block;color:#8d8d96}
section p{margin-top:1.25rem;max-width:30rem;color:#c4c4ca;font-size:1.0625rem}
h2{font-size:1.75rem;line-height:1.1}
form{display:grid;gap:1.1rem;padding:clamp(1.25rem,.75rem + 1.6vw,2rem);background:var(--sheet);border:1px solid var(--rule);border-radius:18px;box-shadow:0 30px 80px #000}
label{color:var(--soft);font-size:.875rem}
input{display:block;width:100%;min-height:2.75rem;margin-top:.35rem;padding:.5rem .75rem;border:1px solid var(--edge);border-radius:8px;background:#000;color:var(--ink);font:inherit;font-size:1rem}
button{min-height:2.75rem;margin-top:.4rem;padding:.5rem 1rem;border:0;border-radius:8px;background:var(--ink);color:#000;font:inherit;font-weight:500;cursor:pointer}
button:hover{background:#cfcfd4}
:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
[role=alert]{color:var(--HOLD)}
@media (max-width:52rem){main{grid-template-columns:minmax(0,1fr);padding-top:1.5rem}}
`;
