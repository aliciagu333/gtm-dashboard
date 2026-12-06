// BP-03d interaction contract rows at the data layer (BR-2). The e2e specs check the screen;
// these check every row's data + audit column and its error / empty / forbidden column.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, ZONE, wsId, ledgerTotal } from "../support/cost";
import { setDailyCap, startBulkRun, costByDay, cancelBulkEstimate } from "@/lib/cost/actions";
import { reserve, settle, budgetStatus } from "@/lib/cost/reservation";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});
const ctx = (ws: string, role: "owner" | "admin" | "member" | "viewer" = "owner") => ({ role, ws, actorId: null });
const audits = async (d: Db, action: string) =>
  (await d.query<{ n: number }>("select count(*)::int as n from audit_log where action = $1", [action])).rows[0].n;
const counter = async (d: Db) => (await d.query<{ v: string }>("select value as v from app_meta where name = 'change_counter'")).rows[0].v;

describe("SETTINGS.cost.cap", () => {
  it("saves a new limit, writes an audit row and the meter recalculates", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "SETTINGS.cost.cap ... Cap updated; audit row"
    db = await openMemoryDb();
    const ws = await wsId(db);
    const r = await setDailyCap(db, ctx(ws), { usd: "5.50", nowMs: T0, zone: ZONE });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.belowSpend).toBe(false);
    expect(Number((await db.query<{ c: string }>("select cost_cap_usd as c from workspaces where id = $1", [ws])).rows[0].c)).toBe(5.5);
    expect(await audits(db, "settings.cost.cap")).toBe(1);
    expect((await budgetStatus(db, ws, { nowMs: T0, zone: ZONE })).capUsd).toBe(5.5);
  });

  it("below today's spend: saved with a warning that research pauses now", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "Below today's spend: warning that research pauses now"
    db = await openMemoryDb();
    const ws = await wsId(db);
    const res = await reserve(db, { ws, kind: "research", usd: 2, nowMs: T0, zone: ZONE });
    if (res.ok) await settle(db, res.ledgerId, 2);
    const r = await setDailyCap(db, ctx(ws), { usd: "1", nowMs: T0, zone: ZONE });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.belowSpend).toBe(true);
      expect(r.message).toMatch(/research pauses now/i);
    }
    expect((await budgetStatus(db, ws, { nowMs: T0, zone: ZONE })).researchPaused).toBe(true);
  });

  for (const bad of ["", "abc", "-1", "0", "1e9", "10001", "3.333"]) {
    it(`invalid input "${bad}" is refused with a field message and nothing changes`, async () => {
      // @spec: prompts/BP-03d-cost-cap-meter.md "SETTINGS.cost.cap ... invalid: field message"
      db = await openMemoryDb();
      const ws = await wsId(db);
      const before = await counter(db);
      const r = await setDailyCap(db, ctx(ws), { usd: bad, nowMs: T0, zone: ZONE });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toMatch(/dollar/i);
      expect(await counter(db)).toBe(before);
      expect(await audits(db, "settings.cost.cap")).toBe(0);
    });
  }

  it("only the Owner can change the limit", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "SETTINGS.cost.cap | Daily cost limit field + Save | Owner"
    db = await openMemoryDb();
    const ws = await wsId(db);
    const r = await setDailyCap(db, ctx(ws, "member"), { usd: "9", nowMs: T0, zone: ZONE });
    expect(r.ok).toBe(false);
    expect(await audits(db, "settings.cost.cap")).toBe(0);
  });
});

describe("SETTINGS.cost.table", () => {
  it("daily values for the table equal the meter's values and change nothing", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "SETTINGS.cost.table ... Table with the same daily values | None"
    db = await openMemoryDb();
    const ws = await wsId(db);
    const day1 = T0 - 86_400_000;
    const a = await reserve(db, { ws, kind: "research", usd: 0.5, nowMs: day1, zone: ZONE });
    if (a.ok) await settle(db, a.ledgerId, 0.25);
    const b = await reserve(db, { ws, kind: "drafting", usd: 0.5, nowMs: T0, zone: ZONE });
    if (b.ok) await settle(db, b.ledgerId, 0.4);
    const before = await counter(db);
    const days = await costByDay(db, ws, { nowMs: T0, zone: ZONE, days: 7 });
    expect(days).toHaveLength(7);
    expect(days[6]).toEqual({ day: "2026-12-07", usd: 0.4, perMeeting: null });
    expect(days[5]).toEqual({ day: "2026-12-06", usd: 0.25, perMeeting: null });
    expect(days.slice(0, 5).every((d) => d.usd === 0)).toBe(true);
    expect(await counter(db)).toBe(before);
  });

  it("no runs: every day is zero (the screen shows the empty state)", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "SETTINGS.cost.table ... No runs: empty state"
    db = await openMemoryDb();
    const ws = await wsId(db);
    const days = await costByDay(db, ws, { nowMs: T0, zone: ZONE, days: 7 });
    expect(days.every((d) => d.usd === 0)).toBe(true);
  });
});

describe("BULK.estimate.confirm / BULK.estimate.cancel", () => {
  it("Start reserves the cost and creates the run rows", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "BULK.estimate.confirm ... Cost reserved; run rows created"
    db = await openMemoryDb();
    const ws = await wsId(db);
    const r = await startBulkRun(db, ctx(ws), { accounts: ["a", "b", "c"], nowMs: T0, zone: ZONE });
    expect(r.ok).toBe(true);
    expect(await ledgerTotal(db, ws)).toBeGreaterThan(0);
    expect((await db.query<{ n: number }>("select count(*)::int as n from bulk_runs where status = 'started'")).rows[0].n).toBe(1);
    expect((await db.query<{ n: number }>("select count(*)::int as n from batch_items")).rows[0].n).toBe(3);
    expect(await audits(db, "bulk.start")).toBe(1);
  });

  it("over the cap: refused with the reason; nothing reserved, no run rows", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "BULK.estimate.confirm ... over the cap: refused with the reason"
    db = await openMemoryDb();
    const ws = await wsId(db);
    const res = await reserve(db, { ws, kind: "research", usd: 2.99, nowMs: T0, zone: ZONE });
    if (res.ok) await settle(db, res.ledgerId, 2.99);
    const r = await startBulkRun(db, ctx(ws), { accounts: ["a", "b", "c"], nowMs: T0, zone: ZONE });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/daily limit/i);
    expect(await ledgerTotal(db, ws)).toBeCloseTo(2.99, 6);
    expect((await db.query<{ n: number }>("select count(*)::int as n from bulk_runs")).rows[0].n).toBe(0);
    expect(await audits(db, "bulk.start")).toBe(0);
  });

  it("only the Owner can start a bulk run", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "BULK.estimate.confirm | ... | Owner"
    db = await openMemoryDb();
    const ws = await wsId(db);
    const r = await startBulkRun(db, ctx(ws, "viewer"), { accounts: ["a"], nowMs: T0, zone: ZONE });
    expect(r.ok).toBe(false);
    expect((await db.query<{ n: number }>("select count(*)::int as n from cost_ledger")).rows[0].n).toBe(0);
  });

  it("Cancel reserves nothing and writes nothing", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "BULK.estimate.cancel ... Nothing reserved"
    db = await openMemoryDb();
    const ws = await wsId(db);
    const before = await counter(db);
    expect(cancelBulkEstimate()).toEqual({ closed: true });
    expect(await counter(db)).toBe(before);
    expect((await db.query<{ n: number }>("select count(*)::int as n from cost_ledger")).rows[0].n).toBe(0);
  });
});
