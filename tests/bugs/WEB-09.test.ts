// WEB-09: JS-rendered SPA returns an empty shell. The page is stored with outcome "js_required" (a "couldn't read" outcome with a reason)
// and no fact can be stored from it; the client does not retry or try to get around it.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { noSleep } from "../support/ai";
import { NOW, wsOf, page, fetchOk, recording, costBook } from "../support/research";
import { createResearchClient } from "@/lib/research/client";
import { storeClaim } from "@/lib/research/store";
import { classifyPage } from "@/lib/research/page-outcome";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

describe("WEB-09 JS-rendered SPA returns an empty shell", () => {
  it("classifies the recorded fixture as js_required with a reason", () => {
    const r = classifyPage({ text: page("spa-shell.txt"), mediaType: "text/plain" });
    expect(r.outcome).toBe("js_required");
    expect((r.reason ?? "").length).toBeGreaterThan(0);
    expect(classifyPage({ text: page("article.txt"), mediaType: "text/plain" }).outcome).toBe("ok");
  });

  it("an HTML shell with an empty mount point is js_required", () => {
    const html = '<!doctype html><html><head><title>Acme</title><script src="/app.js"></script></head><body><div id="root"></div></body></html>';
    expect(classifyPage({ text: html, mediaType: "text/html" }).outcome).toBe("js_required");
    const next = '<html><body><div id="__next"></div><noscript>Enable JavaScript</noscript></body></html>';
    expect(classifyPage({ text: next, mediaType: "text/html" }).outcome).toBe("js_required");
  });

  it("a fetched fixture gives status js_required, one call, and 0 evidence", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const url = "https://acme.example/page";
    const { transport, requests } = recording([fetchOk({ url, text: page("spa-shell.txt") })]);
    const cost = costBook();
    const c = createResearchClient({ db, ws, transport, nowMs: () => NOW, sleep: noSleep, reserve: cost.reserve, settle: cost.settle });
    c.allowUserUrl(url);
    const f = await c.fetch(url);
    expect(f.status === "stored" ? f.outcome : f.status).toBe("js_required");
    expect(requests).toHaveLength(1);
    const claim = await storeClaim(db, { ws, url, subject: "acme.example", claimText: "x", quote: "You need to enable JavaScript to run this app.", statedOrInferred: "stated" });
    expect(claim.ok).toBe(false);
    const n = await db.query<{ n: number }>("select count(*)::int as n from evidence_claims");
    expect(n.rows[0].n).toBe(0);
  });
});
