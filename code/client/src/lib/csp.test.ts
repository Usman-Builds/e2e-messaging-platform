import assert from "node:assert/strict";
import test from "node:test";
import { secure } from "./csp.ts";

const API = "https://api.example.com";
const ask = (headers: Record<string, string> = {}) =>
  secure(new Headers(headers), API, false);
const nonceOf = (csp: string) => /'nonce-([^']+)'/.exec(csp)?.[1];

test("every page gets its own nonce, named in the policy", () => {
  const a = ask();
  const b = ask();
  assert.equal(nonceOf(a.csp), a.nonce);
  assert.notEqual(a.nonce, b.nonce);
});

test("scripts cannot run inline or from other sites", () => {
  const scripts = /script-src ([^;]+)/.exec(ask().csp)![1];
  assert.ok(!scripts.includes("'unsafe-inline'"));
  assert.ok(!scripts.includes("'unsafe-eval'"));
  assert.ok(!/https?:|\*/.test(scripts));
  assert.match(ask().csp, /object-src 'none'/);
  assert.match(ask().csp, /frame-ancestors 'none'/);
  assert.match(ask().csp, /connect-src 'self' https:\/\/api\.example\.com wss:\/\/api\.example\.com/);
});

test("eval is allowed only in development", () => {
  const dev = secure(new Headers(), API, true).csp;
  assert.match(dev, /script-src [^;]*'unsafe-eval'/);
});

test("a nonce or policy sent by the browser is not trusted", () => {
  const { headers, csp, nonce } = ask({
    "x-nonce": "attacker",
    "content-security-policy": "script-src *",
  });
  assert.notEqual(nonce, "attacker");
  assert.equal(headers.get("x-nonce"), nonce);
  assert.equal(headers.get("content-security-policy"), csp);
  assert.ok(!csp.includes("script-src *"));
});
