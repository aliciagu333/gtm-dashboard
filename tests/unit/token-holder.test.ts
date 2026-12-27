// D273 (Tier 1, GC-G4): Google access follows the founder from page to page through the service
// worker's memory only. It is never written to a cache, a database or browser storage.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { createTokenHolder, ownedBy, type HeldTokens } from "@/lib/auth/token-holder";
import type { GoogleToken } from "@/lib/auth/token";

const NOW = 1_700_000_000_000;
const tok = (over: Partial<GoogleToken> = {}): GoogleToken => ({ accessToken: "ya29.secret", scopes: ["s"], email: "f@example.com", expiresAtMs: NOW + 3_600_000, ...over });

/** sw.js run in a sandbox: its message handler, and every cache or storage call it makes. */
function worker() {
  const handlers: Record<string, (e: unknown) => void> = {};
  const touched: string[] = [];
  const spy = (name: string) => new Proxy({}, { get: (_t, p) => (...a: unknown[]) => (touched.push(`${name}.${String(p)}`, JSON.stringify(a)), Promise.resolve({ put: () => undefined, addAll: () => undefined })) });
  const self = { addEventListener: (n: string, f: (e: unknown) => void) => (handlers[n] = f), location: { origin: "https://app.example" }, skipWaiting: () => undefined, clients: { claim: () => undefined } };
  vm.runInNewContext(readFileSync("public/sw.js", "utf8"), { self, caches: spy("caches"), indexedDB: spy("indexedDB"), fetch: () => Promise.reject(new Error("no")), URL, Promise, Date: { now: () => NOW } });
  const send = (data: unknown, origin = "https://app.example") =>
    new Promise<unknown>((resolve) => {
      let answered = false;
      handlers.message({ data, origin, source: { url: `${origin}/` }, ports: [{ postMessage: (m: unknown) => ((answered = true), resolve(m)) }] });
      setTimeout(() => answered || resolve(undefined), 5);
    });
  return { send, touched };
}

describe("the service worker holds Google access in memory only (GC-G4)", () => {
  it("gives a later page what an earlier page left, and forgets it on sign-out", async () => {
    const w = worker();
    expect(await w.send({ type: "gtm-token-get" })).toEqual({ signin: null, gmail: null });
    await w.send({ type: "gtm-token-put", tokens: { signin: tok(), gmail: null } });
    expect(await w.send({ type: "gtm-token-get" })).toMatchObject({ signin: { accessToken: "ya29.secret" } });
    await w.send({ type: "gtm-token-clear" });
    expect(await w.send({ type: "gtm-token-get" })).toEqual({ signin: null, gmail: null });
  });

  it("never answers with expired access, and never answers another origin", async () => {
    const w = worker();
    await w.send({ type: "gtm-token-put", tokens: { signin: tok({ expiresAtMs: NOW - 1 }), gmail: null } });
    expect(await w.send({ type: "gtm-token-get" })).toEqual({ signin: null, gmail: null });
    await w.send({ type: "gtm-token-put", tokens: { signin: tok(), gmail: null } });
    expect(await w.send({ type: "gtm-token-get" }, "https://evil.example")).toBeUndefined();
  });

  it("writes it nowhere: no cache, database or storage call", async () => {
    const w = worker();
    await w.send({ type: "gtm-token-put", tokens: { signin: tok(), gmail: tok() } });
    await w.send({ type: "gtm-token-get" });
    expect(w.touched).toEqual([]);
    const page = readFileSync("src/lib/auth/token-holder.ts", "utf8");
    expect(page).not.toMatch(/localStorage|sessionStorage|indexedDB|caches|document\.cookie|console\./);
  });
});

describe("the page side", () => {
  const held: HeldTokens = { signin: tok(), gmail: null };
  const fake = (answer: unknown) => ({ postMessage: vi.fn((_m: unknown, ports?: Transferable[]) => { if (answer !== undefined && ports?.[0]) (ports[0] as MessagePort).postMessage(answer); }) });

  it("reads held access, drops anything expired or malformed", async () => {
    expect(await createTokenHolder(() => fake(held), { nowMs: () => NOW }).read()).toEqual(held);
    expect(await createTokenHolder(() => fake({ signin: tok({ expiresAtMs: NOW }), gmail: { nope: 1 } }), { nowMs: () => NOW }).read()).toEqual({ signin: null, gmail: null });
  });

  it("no worker, or one that doesn't answer, means signed out as before; it never hangs", async () => {
    expect(await createTokenHolder(() => null, { nowMs: () => NOW }).read()).toEqual({ signin: null, gmail: null });
    expect(await createTokenHolder(() => fake(undefined), { nowMs: () => NOW, timeoutMs: 20 }).read()).toEqual({ signin: null, gmail: null });
  });

  it("only the account remembered on this browser may use it", () => {
    const both = { signin: tok(), gmail: tok() };
    expect(ownedBy(both, tok().email.toUpperCase())).toEqual(both);
    expect(ownedBy(both, "someone@else.example.com")).toEqual({ signin: null, gmail: null });
    expect(ownedBy(both, null)).toEqual({ signin: null, gmail: null });
  });
});
