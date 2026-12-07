// BP-03b research client: a failed call is reported plainly, never as found content, and the
// reservation is settled to what was actually billed (D310: SearchResult gains an "error" status;
// a fetch that fails is a stored "couldn't read" source, as the CT-1 contract's FetchResult says).
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { noSleep } from "../support/ai";
import { NOW, wsOf, costBook } from "../support/research";
import type { Transport } from "@/lib/ai/client";
import { createResearchClient } from "@/lib/research/client";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const failing: Transport = async () => ({
  status: 500,
  headers: {},
  body: { type: "error", error: { type: "api_error", message: "Internal server error" } },
});

describe("BP-03b research client errors", () => {
  it("a search whose call fails returns status error, stores nothing, and settles to $0", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const cost = costBook();
    const c = createResearchClient({ db, ws, transport: failing, nowMs: () => NOW, sleep: noSleep, maxAttempts: 1, reserve: cost.reserve, settle: cost.settle });
    const r = await c.search("acme");
    expect(r.status).toBe("error");
    const settled = cost.calls.filter((x) => x.kind === "settle");
    expect(settled).toHaveLength(1);
    expect(settled[0].usd).toBe(0);
    const n = await db.query<{ n: number }>("select count(*)::int as n from sources");
    expect(n.rows[0].n).toBe(0);
  });

  it("a fetch whose call fails is stored as unreadable with the error as its reason", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const cost = costBook();
    const c = createResearchClient({ db, ws, transport: failing, nowMs: () => NOW, sleep: noSleep, maxAttempts: 1, reserve: cost.reserve, settle: cost.settle });
    c.allowUserUrl("https://acme.example/about");
    const f = await c.fetch("https://acme.example/about");
    expect(f).toMatchObject({ status: "stored", outcome: "unreadable" });
    const row = await db.query<{ outcome: string; outcome_reason: string | null; snapshot_text: string | null }>(
      "select outcome, outcome_reason, snapshot_text from sources",
    );
    expect(row.rows[0].outcome).toBe("unreadable");
    expect((row.rows[0].outcome_reason ?? "").length).toBeGreaterThan(0);
    expect(row.rows[0].snapshot_text).toBeNull();
  });
});
