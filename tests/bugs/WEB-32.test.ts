// WEB-32: verification uses the stored snapshot (hash, fetched_at), never a refetch, so a page
// that changed later (dynamic or A/B content) cannot flip a verified quote or make a dispute
// irreproducible.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { noSleep } from "../support/ai";
import { NOW, wsOf, page, fetchOk, recording, costBook } from "../support/research";
import { createResearchClient } from "@/lib/research/client";
import { storeClaim, reverifyClaim } from "@/lib/research/store";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

describe("WEB-32 verify against the snapshot", () => {
  it("a snapshot and a live page that differ: verification uses the snapshot and is stable", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const url = "https://acme.example/news/berlin";
    const { transport, requests } = recording([
      fetchOk({ url, text: page("article.txt") }),
      fetchOk({ url, text: "Acme has no plans for an office in Berlin." }),
    ]);
    const cost = costBook();
    const c = createResearchClient({ db, ws, transport, nowMs: () => NOW, sleep: noSleep, reserve: cost.reserve, settle: cost.settle });
    c.allowUserUrl(url);
    await c.fetch(url);
    const claim = await storeClaim(db, {
      ws, url, subject: "acme.example", claimText: "Acme plans to hire forty engineers in Berlin.",
      quote: "The company plans to hire forty engineers for the site over the next year",
      statedOrInferred: "stated",
    });
    expect(claim.ok && claim.verified).toBe(true);
    if (!claim.ok) return;
    await c.fetch(url); // the live page has changed since
    const callsBefore = requests.length;
    const runs = [await reverifyClaim(db, claim.claimId), await reverifyClaim(db, claim.claimId), await reverifyClaim(db, claim.claimId)];
    expect(requests.length).toBe(callsBefore);
    expect(runs.every((r) => r.verified)).toBe(true);
    expect(new Set(runs.map((r) => r.contentHash)).size).toBe(1);
    const own = await db.query<{ h: string }>(
      "select s.content_hash as h from evidence_claims c join sources s on s.id = c.source_id where c.id = $1",
      [claim.claimId],
    );
    expect(runs[0].contentHash).toBe(own.rows[0].h);
  });
});
