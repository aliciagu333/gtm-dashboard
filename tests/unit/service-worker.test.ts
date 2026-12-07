import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { ROOT } from "../support/helpers";

// Issue #96: the service worker's fetch handler. Loaded in a sandbox with a fake caches/fetch.
type Req = { url: string; method: string; mode: string };
type Res = { ok: boolean; status: number; body: string; clone(): Res };
const res = (body: string, status = 200): Res => ({ ok: status >= 200 && status < 300, status, body, clone() { return res(body, status); } });
const key = (r: Req | string) => (typeof r === "string" ? new URL(r, "https://app.test").href : r.url).replace(/\?.*$/, "");

function boot(network: (r: Req) => Promise<Res>, seed: Record<string, string> = {}) {
  const store = new Map<string, Res>(Object.entries(seed).map(([k, v]) => [k, res(v)]));
  const puts: string[] = [];
  const caches = {
    open: async () => ({
      addAll: async () => {},
      put: async (r: Req, v: Res) => { puts.push(key(r)); store.set(key(r), v); },
    }),
    match: async (r: Req | string) => store.get(key(r)),
    keys: async () => [],
    delete: async () => true,
  };
  const handlers: Record<string, (e: unknown) => void> = {};
  const self = { location: { origin: "https://app.test" }, addEventListener: (n: string, h: (e: unknown) => void) => { handlers[n] = h; }, skipWaiting: async () => {}, clients: { claim: async () => {} } };
  vm.runInNewContext(readFileSync(path.join(ROOT, "public", "sw.js"), "utf8"), { self, caches, fetch: network, URL, Promise });
  const fetchOf = async (req: Req) => {
    let answer: Promise<Res> | undefined;
    handlers.fetch({ request: req, respondWith: (p: Promise<Res>) => { answer = p; } });
    return answer === undefined ? "passthrough" : answer;
  };
  return { fetchOf, puts, store };
}
const nav = (p: string): Req => ({ url: `https://app.test${p}`, method: "GET", mode: "navigate" });
const asset = (p: string): Req => ({ url: `https://app.test${p}`, method: "GET", mode: "no-cors" });
const offline = () => Promise.reject(new TypeError("network"));

describe("service worker fetch handler (issue #96)", () => {
  it("a failed script request is a network error, never the home page HTML", async () => {
    const sw = boot(offline, { "https://app.test/": "<html>home</html>" });
    await expect(sw.fetchOf(asset("/_next/static/chunks/a.js")) as Promise<Res>).rejects.toBeTruthy();
  });

  it("an error response is returned but never cached", async () => {
    const sw = boot(async () => res("nope", 404));
    const r = (await sw.fetchOf(asset("/_next/static/chunks/b.js"))) as Res;
    expect(r.status).toBe(404);
    expect(sw.puts).toEqual([]);
  });

  it("a page is network-first: after a deploy the new page wins over the cached old one", async () => {
    const sw = boot(async () => res("<html>new</html>"), { "https://app.test/settings/": "<html>old</html>" });
    const r = (await sw.fetchOf(nav("/settings/"))) as Res;
    expect(r.body).toBe("<html>new</html>");
    expect(sw.store.get("https://app.test/settings/")!.body).toBe("<html>new</html>");
  });

  it("a page opened offline comes from the cache; an uncached one falls back to the cached home page", async () => {
    const sw = boot(offline, { "https://app.test/settings/": "<html>old</html>", "https://app.test/": "<html>home</html>" });
    expect(((await sw.fetchOf(nav("/settings/"))) as Res).body).toBe("<html>old</html>");
    expect(((await sw.fetchOf(nav("/data/"))) as Res).body).toBe("<html>home</html>");
  });

  it("hashed static files stay cache-first", async () => {
    let hits = 0;
    const sw = boot(async () => { hits++; return res("js"); }, { "https://app.test/_next/static/chunks/c.js": "cached" });
    expect(((await sw.fetchOf(asset("/_next/static/chunks/c.js"))) as Res).body).toBe("cached");
    expect(hits).toBe(0);
  });

  it("leaves /status.json, cross-origin and non-GET requests to the network", async () => {
    const sw = boot(async () => res("x"));
    expect(await sw.fetchOf(asset("/status.json"))).toBe("passthrough");
    expect(await sw.fetchOf({ url: "https://other.test/a.js", method: "GET", mode: "no-cors" })).toBe("passthrough");
    expect(await sw.fetchOf({ url: "https://app.test/a", method: "POST", mode: "no-cors" })).toBe("passthrough");
  });
});
