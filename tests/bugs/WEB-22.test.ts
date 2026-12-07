// WEB-22 (BP-03b half): a non-English page is stored with its language, so BP-07's evidence card
// can show "translated" (D159: the card itself is proved in BP-07).
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { wsOf, page } from "../support/research";
import { storeSource, storeClaim } from "@/lib/research/store";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

describe("WEB-22 language is stored", () => {
  it("a German page is stored with lang=de and its evidence keeps the original quote", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const url = "https://acme.example/de/presse";
    const s = await storeSource(db, { ws, url, provenance: "user", mediaType: "text/plain", text: page("german.txt"), fetchedAt: "2026-12-06T11:59:58Z" });
    expect(s.ok).toBe(true);
    const quote = "dass es im nächsten Frühjahr ein neues Entwicklungsbüro in Berlin eröffnen wird";
    const c = await storeClaim(db, { ws, url, subject: "acme.example", claimText: "Acme is opening a Berlin engineering office next spring.", quote, statedOrInferred: "stated" });
    expect(c.ok && c.verified).toBe(true);
    const r = await db.query<{ lang: string; quote: string }>(
      "select s.lang, c.quote from evidence_claims c join sources s on s.id = c.source_id",
    );
    expect(r.rows[0]).toEqual({ lang: "de", quote });
  });
});
