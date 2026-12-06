// Unit coverage for the cost reservation safety core (mutation-scoped: src/lib/cost/reservation.ts).
// Pure helpers plus the ledger math, so every branch of the cap policy is exercised.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import {
  capFractionForKind,
  effectiveCapUsd,
  reserve,
  settle,
  release,
  spentTodayUsd,
  dayKey,
  capReachedMessage,
  DEFAULT_CAP_USD,
  DISCOVERY_FRACTION,
  RESEARCH_FRACTION,
} from "@/lib/cost/reservation";

const DAY = "2026-12-06";
let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});
const WS = async (d: Db) => (await d.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;

describe("cost reservation policy", () => {
  it("default cap and fractions are the agreed values", () => {
    expect(DEFAULT_CAP_USD).toBe(3);
    expect(DISCOVERY_FRACTION).toBe(0.8);
    expect(RESEARCH_FRACTION).toBe(1);
  });

  it("capFractionForKind: discovery 0.8, research/drafting 1.0, triage/optout/kit uncapped", () => {
    expect(capFractionForKind("discovery")).toBe(0.8);
    expect(capFractionForKind("research")).toBe(1);
    expect(capFractionForKind("drafting")).toBe(1);
    expect(capFractionForKind("triage")).toBeNull();
    expect(capFractionForKind("optout")).toBeNull();
    expect(capFractionForKind("kit")).toBeNull();
  });

  it("effectiveCapUsd applies the fraction, Infinity for uncapped kinds", () => {
    expect(effectiveCapUsd(3, "discovery")).toBeCloseTo(2.4, 6);
    expect(effectiveCapUsd(3, "research")).toBeCloseTo(3, 6);
    expect(effectiveCapUsd(3, "triage")).toBe(Number.POSITIVE_INFINITY);
  });

  it("dayKey is the local calendar day as YYYY-MM-DD", () => {
    // 2026-12-06T12:00Z is the 6th in UTC and still the 6th in Los Angeles.
    const noon = Date.parse("2026-12-06T12:00:00Z");
    expect(dayKey(noon, "UTC")).toBe("2026-12-06");
    expect(dayKey(noon, "America/Los_Angeles")).toBe("2026-12-06");
  });

  it("capReachedMessage names the budget and the reset for both discovery and research", () => {
    const d = capReachedMessage("discovery", 3);
    expect(d).toMatch(/80%/);
    expect(d).toMatch(/reset/i);
    const r = capReachedMessage("research", 3);
    expect(r).toMatch(/\$3/);
    expect(r).toMatch(/reset/i);
  });

  it("reserve settles and releases: spent reflects settled, drops on release", async () => {
    db = await openMemoryDb();
    const ws = await WS(db);
    const r = await reserve(db, { ws, day: DAY, kind: "research", amountUsd: 0.5, capUsd: 3 });
    expect(r.ok).toBe(true);
    expect(await spentTodayUsd(db, ws, DAY)).toBeCloseTo(0.5, 6);
    await settle(db, r.reservationId!, 0.4); // actual came in lower than reserved
    expect(await spentTodayUsd(db, ws, DAY)).toBeCloseTo(0.4, 6);

    const r2 = await reserve(db, { ws, day: DAY, kind: "research", amountUsd: 0.2, capUsd: 3 });
    await release(db, r2.reservationId!);
    expect(await spentTodayUsd(db, ws, DAY)).toBeCloseTo(0.4, 6);
  });

  it("an uncapped kind is reserved even past the cap", async () => {
    db = await openMemoryDb();
    const ws = await WS(db);
    await reserve(db, { ws, day: DAY, kind: "research", amountUsd: 3, capUsd: 3 }); // at cap
    const triage = await reserve(db, { ws, day: DAY, kind: "triage", amountUsd: 1, capUsd: 3 });
    expect(triage.ok).toBe(true);
  });

  it("discovery is refused at 80% while research still fits to 100%", async () => {
    db = await openMemoryDb();
    const ws = await WS(db);
    await reserve(db, { ws, day: DAY, kind: "research", amountUsd: 2.4, capUsd: 3 });
    expect((await reserve(db, { ws, day: DAY, kind: "discovery", amountUsd: 0.01, capUsd: 3 })).ok).toBe(false);
    expect((await reserve(db, { ws, day: DAY, kind: "research", amountUsd: 0.6, capUsd: 3 })).ok).toBe(true);
  });
});
