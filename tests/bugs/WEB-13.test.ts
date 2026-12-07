// WEB-13: a paywall teaser is not the full article. The page is stored with outcome "partial" (a "couldn't read" outcome with a reason)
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

describe("WEB-13 a paywall teaser is not the full article", () => {
  it("classifies the recorded fixture as partial with a reason", () => {
    const r = classifyPage({ text: page("paywall.txt"), mediaType: "text/plain" });
    expect(r.outcome).toBe("partial");
    expect((r.reason ?? "").length).toBeGreaterThan(0);
    expect(classifyPage({ text: page("article.txt"), mediaType: "text/plain" }).outcome).toBe("ok");
  });

  it("a fetched fixture gives status partial, one call, and 0 evidence", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const url = "https://acme.example/page";
    const { transport, requests } = recording([fetchOk({ url, text: page("paywall.txt") })]);
    const cost = costBook();
    const c = createResearchClient({ db, ws, transport, nowMs: () => NOW, sleep: noSleep, reserve: cost.reserve, settle: cost.settle });
    c.allowUserUrl(url);
    const f = await c.fetch(url);
    expect(f.status === "stored" ? f.outcome : f.status).toBe("partial");
    expect(requests).toHaveLength(1);
    const claim = await storeClaim(db, { ws, url, subject: "acme.example", claimText: "x", quote: "Acme, the payments startup, has raised a new funding round to grow its team", statedOrInferred: "stated" });
    expect(claim.ok).toBe(false);
    const n = await db.query<{ n: number }>("select count(*)::int as n from evidence_claims");
    expect(n.rows[0].n).toBe(0);
  });
});
