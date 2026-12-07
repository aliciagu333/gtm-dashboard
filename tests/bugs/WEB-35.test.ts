// WEB-35: web search and fetch cost is capped. max_uses on every call, the worst case reserved
// through BP-03d's reservation before each call (D159), and a batch whose estimate exceeds the
// cap refused before any call.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { noSleep } from "../support/ai";
import { NOW, wsOf, searchOk, recording, costBook, toolsOf } from "../support/research";
import { createResearchClient } from "@/lib/research/client";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

describe("WEB-35 research cost is reserved before it is spent", () => {
  it("a batch whose estimate exceeds the cap is refused before any call", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const { transport, requests } = recording([searchOk([{ url: "https://acme.example/" }])]);
    const cost = costBook({ refuse: true });
    const c = createResearchClient({ db, ws, transport, nowMs: () => NOW, sleep: noSleep, reserve: cost.reserve, settle: cost.settle });
    const r = await c.searchMany(["acme berlin", "acme hiring", "acme funding"], { maxUses: 2 });
    expect(r).toEqual({ status: "refused", reason: "cost_cap" });
    expect(requests).toHaveLength(0);
    // One reservation for the whole batch, sized for every search it could run.
    expect(cost.calls).toHaveLength(1);
    expect(cost.calls[0].usd).toBeGreaterThanOrEqual(3 * 2 * 0.01);
  });

  it("an accepted batch reserves once up front, sets max_uses on every call, and settles from usage", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const log: string[] = [];
    const { transport, requests } = recording([searchOk([{ url: "https://acme.example/" }], { requests: 2 })], log);
    const cost = costBook({}, log);
    const c = createResearchClient({ db, ws, transport, nowMs: () => NOW, sleep: noSleep, reserve: cost.reserve, settle: cost.settle });
    const r = await c.searchMany(["a", "b"], { maxUses: 2 });
    expect(r.status).toBe("ok");
    expect(log[0]).toBe("reserve");
    expect(log.filter((x) => x === "reserve")).toHaveLength(1);
    expect(requests).toHaveLength(2);
    for (const q of requests) expect(toolsOf(q)[0].max_uses).toBe(2);
    const settled = cost.calls.filter((x) => x.kind === "settle").reduce((s, x) => s + x.usd, 0);
    expect(settled).toBeGreaterThanOrEqual(2 * 2 * 0.01); // 2 calls × 2 web_search_requests × $0.01
  });
});
