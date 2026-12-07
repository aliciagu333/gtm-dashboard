// WEB-20: a search-result snippet (cited_text) is a lead only. Evidence needs a fetched snapshot
// that contains the quote.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { noSleep } from "../support/ai";
import { NOW, wsOf, searchOk, recording, costBook } from "../support/research";
import { createResearchClient } from "@/lib/research/client";
import { storeClaim } from "@/lib/research/store";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

describe("WEB-20 a snippet is not page evidence", () => {
  it("a snippet-only quote gives 0 evidence", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const url = "https://acme.example/news/lisbon";
    const snippet = "Acme is hiring two hundred engineers in Lisbon and Madrid this winter";
    const { transport } = recording([searchOk([{ url, title: "Acme hiring" }], { citedText: snippet })]);
    const cost = costBook();
    const c = createResearchClient({ db, ws, transport, nowMs: () => NOW, sleep: noSleep, reserve: cost.reserve, settle: cost.settle });
    const s = await c.search("acme hiring lisbon");
    expect(s.status).toBe("ok");
    const r = await storeClaim(db, { ws, url, subject: "acme.example", claimText: "Acme is hiring in Lisbon.", quote: snippet, statedOrInferred: "stated" });
    expect(r.ok).toBe(false);
    const n = await db.query<{ n: number }>("select count(*)::int as n from evidence_claims");
    expect(n.rows[0].n).toBe(0);
    const src = await db.query<{ n: number }>("select count(*)::int as n from sources");
    expect(src.rows[0].n).toBe(0); // a search result is not a source until it is fetched
  });
});
