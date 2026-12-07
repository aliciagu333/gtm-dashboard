// BP-03b research cost wiring (WEB-35, GC-G3, D312): the research client's reserve/settle,
// wired to BP-03d's cost ledger for job kind "research", reserves before the call, records the
// real cost after it, and refuses at the daily cap with no call made.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { noSleep } from "../support/ai";
import { NOW, wsOf, searchOk, recording } from "../support/research";
import { createResearchClient, ledgerCostDeps } from "@/lib/research/client";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const ZONE = "America/Los_Angeles";

describe("BP-03b research client on BP-03d's ledger", () => {
  it("a search reserves on the ledger for research and settles to the cost the usage reports", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const { transport, requests } = recording([searchOk([{ url: "https://acme.example/" }], { requests: 2, inputTokens: 1000, outputTokens: 100 })]);
    const c = createResearchClient({ db, ws, transport, nowMs: () => NOW, sleep: noSleep, ...ledgerCostDeps(db, ws, { nowMs: () => NOW, zone: ZONE }) });
    const r = await c.search("acme", { maxUses: 2 });
    expect(r.status).toBe("ok");
    expect(requests).toHaveLength(1);
    const rows = await db.query<{ job_kind: string; status: string; reserved_usd: string; settled_usd: string }>(
      "select job_kind, status, reserved_usd::text, settled_usd::text from cost_ledger",
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0].job_kind).toBe("research");
    expect(rows.rows[0].status).toBe("settled");
    // 2 searches at $0.01 plus 1,000 input and 100 output tokens of the small model.
    expect(Number(rows.rows[0].settled_usd)).toBeGreaterThanOrEqual(0.02);
    expect(Number(rows.rows[0].settled_usd)).toBeLessThan(0.021);
    expect(Number(rows.rows[0].reserved_usd)).toBeGreaterThanOrEqual(Number(rows.rows[0].settled_usd));
  });

  it("at the daily cap a fetch is refused with cost_cap before any call and nothing is stored", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    await db.writeInfra("test.cap", async (tx) => {
      await tx.query("update workspaces set cost_cap_usd = 0.01 where id = $1", [ws]);
    });
    const cost = ledgerCostDeps(db, ws, { nowMs: () => NOW, zone: ZONE });
    // Today's whole $0.01 is already reserved by another research call.
    expect(await cost.reserve(0.01, { kind: "web_fetch", calls: 1 })).toMatchObject({ ok: true });
    const { transport, requests } = recording([searchOk([])]);
    const c = createResearchClient({ db, ws, transport, nowMs: () => NOW, sleep: noSleep, ...cost });
    c.allowUserUrl("https://acme.example/about");
    expect(await c.fetch("https://acme.example/about")).toEqual({ status: "refused", reason: "cost_cap" });
    expect(await c.search("acme", { maxUses: 3 })).toEqual({ status: "refused", reason: "cost_cap" });
    expect(requests).toHaveLength(0);
    const n = await db.query<{ n: number }>("select count(*)::int as n from sources");
    expect(n.rows[0].n).toBe(0);
  });
});
