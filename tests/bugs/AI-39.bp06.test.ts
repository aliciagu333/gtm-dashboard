import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { researchedAccount, sourceGone } from "../support/account-page";
import { readAccountPage } from "@/lib/accounts/page";

// AI-39 (re-tested at BP-06; home BP-03b): fabricated or dead source URLs are never shown as
// sources. Every URL on the account page is a URL the fetcher stored (a `sources` row with
// outcome ok); a source whose re-check is gone is shown as "Source no longer available".
let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("AI-39 the account page shows only fetched sources", () => {
  it("every card and criterion URL is a stored source with outcome ok", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md AI-39 "URLs in evidence must equal a URL the fetcher actually retrieved"
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const page = await readAccountPage(db, s.ctx.ws, s.accountId);
    const urls = [...page.cards.map((c: { url: string }) => c.url), ...page.criteria.map((c: { url: string | null }) => c.url).filter(Boolean)];
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) {
      const r = await db.query<{ n: number }>("select count(*)::int as n from sources where url = $1 and outcome = 'ok' and workspace_id = $2", [u, s.ctx.ws]);
      expect({ u, stored: r.rows[0].n > 0 }).toEqual({ u, stored: true });
    }
  });

  it("a source that is gone on re-check is marked, not shown as a live link", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md AI-39 (dead URLs); prompts/BP-06 CARD.source "Dead link"
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    await sourceGone(db, s.ctx.ws, s.sources[4]);
    const page = await readAccountPage(db, s.ctx.ws, s.accountId);
    expect(page.cards.find((c: { cardId: string }) => c.cardId === s.claims[4])?.sourceGone).toBe(true);
  });
});
