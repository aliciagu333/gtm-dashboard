// AI-39: evidence URLs must equal a URL the fetcher actually retrieved (a `sources` row, D158:
// AI-39's fetch_snapshot = sources). The model never supplies a URL that becomes evidence.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { wsOf, page, insertClaimRaw } from "../support/research";
import { storeSource, storeClaim } from "@/lib/research/store";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

describe("AI-39 evidence must point at a fetched source", () => {
  it("rejects extractor output whose URL is not a fetched source", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    await storeSource(db, { ws, url: "https://acme.example/news/berlin", provenance: "user", mediaType: "text/plain", text: page("article.txt"), fetchedAt: "2026-12-06T11:59:58Z" });
    const r = await storeClaim(db, {
      ws,
      url: "https://acme.example/news/berlin-office-invented",
      subject: "acme.example",
      claimText: "Acme is opening a Berlin office.",
      quote: "it will open a new engineering office in Berlin next spring",
      statedOrInferred: "stated",
    });
    expect(r).toMatchObject({ ok: false, code: "unknown_source" });
    const n = await db.query<{ n: number }>("select count(*)::int as n from evidence_claims");
    expect(n.rows[0].n).toBe(0);
  });

  it("the database refuses a claim whose source_id is not a real source", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    await expect(insertClaimRaw(db, ws, { source_id: "00000000-0000-4000-8000-000000000001" })).rejects.toThrow();
  });
});
