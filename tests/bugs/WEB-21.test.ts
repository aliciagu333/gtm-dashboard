// WEB-21: page size versus token budget. The fetch asks for a capped page (max_content_tokens) and
// the stored snapshot is cut to a fixed cap with truncated=true, so a 400 KB page never becomes a
// 100K-token prompt.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { noSleep } from "../support/ai";
import { NOW, wsOf, fetchOk, recording, costBook } from "../support/research";
import { createResearchClient } from "@/lib/research/client";
import { FETCH_MAX_CONTENT_TOKENS } from "@/lib/research/tools";
import { SNAPSHOT_MAX_CHARS } from "@/lib/research/snapshot";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

describe("WEB-21 giant pages are capped and marked truncated", () => {
  it("the caps stay well under a 100K-token prompt", () => {
    expect(FETCH_MAX_CONTENT_TOKENS).toBeGreaterThan(0);
    expect(FETCH_MAX_CONTENT_TOKENS).toBeLessThanOrEqual(100_000);
    expect(SNAPSHOT_MAX_CHARS).toBeGreaterThan(0);
    expect(SNAPSHOT_MAX_CHARS).toBeLessThanOrEqual(400_000);
  });

  it("a 400 KB page is stored within the cap with truncated=true; a small page is not truncated", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const big = "Acme builds payment tools for small businesses. ".repeat(8_500); // ~400 KB
    const small = "Acme builds payment tools for small businesses across Europe and North America.";
    const { transport } = recording([fetchOk({ url: "https://acme.example/big", text: big }), fetchOk({ url: "https://acme.example/small", text: small })]);
    const cost = costBook();
    const c = createResearchClient({ db, ws, transport, nowMs: () => NOW, sleep: noSleep, reserve: cost.reserve, settle: cost.settle });
    c.allowUserUrl("https://acme.example/big");
    c.allowUserUrl("https://acme.example/small");
    await c.fetch("https://acme.example/big");
    await c.fetch("https://acme.example/small");
    const r = await db.query<{ url: string; truncated: boolean; len: number }>(
      "select url, truncated, length(snapshot_text)::int as len from sources order by url",
    );
    expect(r.rows[0]).toMatchObject({ url: "https://acme.example/big", truncated: true });
    expect(r.rows[0].len).toBeLessThanOrEqual(SNAPSHOT_MAX_CHARS);
    expect(r.rows[1]).toMatchObject({ url: "https://acme.example/small", truncated: false, len: small.length });
  });
});
