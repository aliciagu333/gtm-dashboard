// BP-25 tests-first (tests-ahead draft): the universe at scale (F-S2-17), the watch-list
// refresher, queue capacity, the 2,000-account cost report and free-source rate limits as
// settings (D581, D582). Jobs run only in the leader tab while the app is open (JOB-44): every
// run here is one call made "while open", with an explicit clock.
//
// Module API these tests fix for the builder:
//   @/lib/research/universe
//     runUniverseBuilder(db, deps, { ws, nowMs, zone }) ->
//       { status: "done" | "stopped", stopReason: null | "discovery_paused" | "cost_cap" | "spend_paused" | "source_down",
//         added, merged, review: { domain, matchesDomain, reason: "registry_id" }[] }
//       deps = { batchEstimateUsd: number,
//                fetchBatch(): Promise<{ status: "ok", rows: UniverseCandidate[], actualUsd } | { status: "down", source } | { status: "empty" }> }
//       UniverseCandidate = { domain, name, registryIds?: { ch_number?, cik? }, cheap?: { industry?, size_band?, region? } }
//       Each batch reserves batchEstimateUsd as job kind "discovery" (BP-03d) before fetchBatch and
//       settles to actualUsd; a refusal stops the run and keeps what was added.
//     universeCount(db, ws) -> number
//     searchUniverse(db, ws, { query?, page }) -> { rows: { accountId, domain, name }[], total, pageSize: 50 }
//   @/lib/research/watchlist
//     refreshWatchList(db, deps, { ws, nowMs, zone }) -> { checked: string[] (in order), stopReason: null | "cost_cap" | "spend_paused" }
//       deps = { estimateUsd: number, refreshAccount(accountId): Promise<{ actualUsd, newSourceIds: string[] }> }
//       Watch accounts only, oldest-checked first (never checked first); at most WATCH_CATCH_UP_MAX per run.
//     WATCH_CATCH_UP_MAX, WATCH_LIST_DEFAULT (500), WATCH_LIST_MAX (2,000)
//     refreshCostReport(db, ws, { accounts }) -> { basis: "ledger" | "none", runs, perAccountUsd: number | null, totalUsd: number | null, text }
//     setWatchListLimit(db, ctx, { size, reportSeen, idempotencyId }) -> ActionResult (runAction; audit row)
//   @/lib/research/capacity
//     dailyNewAccounts({ mailboxCap, emailsPerAccount, contactsPerAccount }) -> number
//     maxActiveQueue({ mailboxCap, emailsPerAccount, contactsPerAccount, weeks }) -> number (weeks clamped to 2..4, 5 send days a week)
//     queueRoom(db, ws, { mailboxCap, emailsPerAccount, contactsPerAccount }) -> number (max minus queued + awaiting_owner)
//   @/lib/research/source-limits
//     PUBLISHED_LIMITS: Record<host, { perMinute }>  (Companies House 120 = 600 per 5 minutes; EDGAR 600 = 10 a second)
//     readSourceLimits(db, ws) -> Record<host, { perMinute, perDay: number | null }>  (defaults at or below the published maximum)
//     saveSourceLimit(db, ctx, { host, perMinute, perDay?, idempotencyId }) -> ActionResult; above the maximum: code "above_published_limit"
//     createHostPacer(db, ws, { nowMs: () => number, sleep(ms) }) -> { wait(host): Promise<"ok" | "refused"> }
//   @/lib/research/client (BP-03b) createResearchClient({ ..., hostPacer }) waits on the pacer before each fetch;
//     "refused" from the pacer is { status: "refused", reason: "host_limit" }.
//   @/lib/accounts/list (BP-05b) listAccounts lists watch and above only; the universe is a count and a paged search.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import {
  CH_HOST,
  DAY,
  EDGAR_HOST,
  NOW,
  ZONE,
  addWatch,
  capUsd,
  count,
  key,
  refreshRuns,
  seedUniverse,
  seedWorkspace,
  spend,
} from "../support/research-extras";
import { recording, fetchOk, costBook } from "../support/research";
import { noSleep } from "../support/ai";
import { runUniverseBuilder, universeCount, searchUniverse } from "@/lib/research/universe";
import {
  refreshWatchList,
  refreshCostReport,
  setWatchListLimit,
  WATCH_CATCH_UP_MAX,
  WATCH_LIST_DEFAULT,
  WATCH_LIST_MAX,
} from "@/lib/research/watchlist";
import { dailyNewAccounts, maxActiveQueue, queueRoom } from "@/lib/research/capacity";
import { PUBLISHED_LIMITS, readSourceLimits, saveSourceLimit, createHostPacer } from "@/lib/research/source-limits";
import { createResearchClient } from "@/lib/research/client";
import { listAccounts } from "@/lib/accounts/list";
import { budgetStatus } from "@/lib/cost/reservation";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

type Candidate = { domain: string; name: string; registryIds?: { ch_number?: string; cik?: string } };
/** A source of `batches` batches of `size` new companies, then "empty". */
function batches(size: number, n: number, actualUsd: number, opts: { downAfter?: number; start?: number } = {}) {
  let i = 0;
  const calls = { n: 0 };
  return {
    calls,
    fetchBatch: async () => {
      calls.n++;
      if (opts.downAfter !== undefined && i >= opts.downAfter) return { status: "down" as const, source: "Companies House" };
      if (i >= n) return { status: "empty" as const };
      const b = (opts.start ?? 0) + i++;
      const rows: Candidate[] = Array.from({ length: size }, (_, k) => ({ domain: `b${b}-${k}.found.example`, name: `Found ${b}-${k}`, registryIds: { ch_number: `F${b}-${k}` } }));
      return { status: "ok" as const, rows, actualUsd };
    },
  };
}

describe("BP-25 universe at scale (F-S2-17)", () => {
  it(
    "50,000 universe rows stay out of the Accounts list: a count and a paged search of 50, while watch and above are listed",
    async () => {
      // @spec: prompts/BP-25-research-extras.md "Accounts lists watch and above, the universe is a count plus a paged search (50 per page)"
      db = await openMemoryDb();
      const ctx = await seedWorkspace(db, "seed");
      await seedUniverse(db, ctx.ws, 50_000);
      await addWatch(db, ctx, "watch-one.example", 3);
      await addWatch(db, ctx, "watch-two.example", 5);
      expect(await universeCount(db, ctx.ws)).toBe(50_000);
      const list = await listAccounts(db, ctx.ws);
      expect(list.total).toBe(2);
      expect(list.rows.map((r: { company: string }) => r.company).sort()).toEqual(["watch-one", "watch-two"]);
      const p1 = await searchUniverse(db, ctx.ws, { page: 1 });
      expect(p1.pageSize).toBe(50);
      expect(p1.rows).toHaveLength(50);
      expect(p1.total).toBe(50_000);
      expect((await searchUniverse(db, ctx.ws, { page: 1000 })).rows).toHaveLength(50);
      expect((await searchUniverse(db, ctx.ws, { page: 1001 })).rows).toHaveLength(0);
      const hit = await searchUniverse(db, ctx.ws, { query: "u-49999.universe", page: 1 });
      expect(hit.rows.map((r: { domain: string }) => r.domain)).toEqual(["u-49999.universe.example"]);
    },
    120_000,
  );

  it("universe discovery stops at 80% of the daily cap and keeps the partial results", async () => {
    // @spec: prompts/BP-25-research-extras.md "Universe discovery stops at 80% of the daily cap and watch-list refresh and research at 100%"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await capUsd(db, ctx.ws, 1);
    const src = batches(100, 50, 0.1);
    const out = await runUniverseBuilder(db, { batchEstimateUsd: 0.1, fetchBatch: src.fetchBatch }, { ws: ctx.ws, nowMs: NOW, zone: ZONE });
    expect(out.status).toBe("stopped");
    expect(out.stopReason).toBe("discovery_paused");
    expect(out.added).toBe(800);
    expect(src.calls.n).toBe(8);
    expect(await universeCount(db, ctx.ws)).toBe(800);
    const b = await budgetStatus(db, ctx.ws, { nowMs: NOW, zone: ZONE });
    expect(b.spentUsd).toBeLessThanOrEqual(0.8 + 1e-9);
    expect(b.discoveryPaused).toBe(true);
    expect(b.researchPaused).toBe(false);
  });

  it("dedupes by domain, then by registry id; a registry-id match on another domain goes to review, never merged", async () => {
    // @spec: docs/spec/AGENTS.md "deduplicate by domain, then by registry ID. Fuzzy matches go to human review and are never merged automatically"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const rows: Candidate[] = [
      { domain: "acme.example", name: "Acme", registryIds: { ch_number: "01234567" } },
      { domain: "WWW.Acme.example", name: "Acme Ltd" },
      { domain: "acme-holdings.example", name: "Acme Holdings", registryIds: { ch_number: "01234567" } },
      { domain: "beta.example", name: "Beta", registryIds: { cik: "0001234" } },
    ];
    let given = false;
    const out = await runUniverseBuilder(
      db,
      { batchEstimateUsd: 0.01, fetchBatch: async () => (given ? { status: "empty" as const } : ((given = true), { status: "ok" as const, rows, actualUsd: 0.01 })) },
      { ws: ctx.ws, nowMs: NOW, zone: ZONE },
    );
    expect(out.status).toBe("done");
    expect(out.merged).toBe(1);
    expect(await count(db, "select 1 from accounts where domain_norm = 'acme.example'")).toBe(1);
    expect(out.review).toEqual([{ domain: "acme-holdings.example", matchesDomain: "acme.example", reason: "registry_id" }]);
    // never merged automatically: Acme keeps its own name and only its own registry id
    const acme = await db.query<{ name: string }>("select name from accounts where domain_norm = 'acme.example'");
    expect(acme.rows[0].name).toBe("Acme");
  });

  it("a registry outage stops the run with the reason, keeps what was found, and the next run carries on", async () => {
    // @spec: prompts/BP-25-research-extras.md "Be ambitious inside the scope: 50,000 companies, a registry outage"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const first = await runUniverseBuilder(db, { batchEstimateUsd: 0.01, fetchBatch: batches(10, 5, 0.01, { downAfter: 2 }).fetchBatch }, { ws: ctx.ws, nowMs: NOW, zone: ZONE });
    expect(first).toMatchObject({ status: "stopped", stopReason: "source_down", added: 20 });
    expect(await universeCount(db, ctx.ws)).toBe(20);
    const next = await runUniverseBuilder(db, { batchEstimateUsd: 0.01, fetchBatch: batches(10, 3, 0.01, { start: 2 }).fetchBatch }, { ws: ctx.ws, nowMs: NOW + DAY, zone: ZONE });
    expect(next).toMatchObject({ status: "done", stopReason: null, added: 30 });
    expect(await universeCount(db, ctx.ws)).toBe(50);
  });
});

describe("BP-25 watch-list refresher (F-S2-17, D582)", () => {
  const refresher = (seen: string[], usd = 0.004) => ({
    estimateUsd: usd,
    refreshAccount: async (id: string) => {
      seen.push(id);
      return { actualUsd: usd, newSourceIds: [] as string[] };
    },
  });

  it("re-checks watch accounts oldest-checked first while the app is open, and nothing else", async () => {
    // @spec: prompts/BP-25-research-extras.md "\"on schedule\" means oldest-checked-first runs while open and a bounded catch-up at the next open"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const three = await addWatch(db, ctx, "three.example", 3);
    const ten = await addWatch(db, ctx, "ten.example", 10);
    const never = await addWatch(db, ctx, "never.example", null);
    const one = await addWatch(db, ctx, "one.example", 1);
    await seedUniverse(db, ctx.ws, 5);
    const seen: string[] = [];
    const out = await refreshWatchList(db, refresher(seen), { ws: ctx.ws, nowMs: NOW, zone: ZONE });
    expect(out.checked).toEqual([never, ten, three, one]);
    expect(seen).toEqual([never, ten, three, one]);
    expect(out.stopReason).toBeNull();
  });

  it("after a long gap with the app closed, one open runs a bounded catch-up, oldest first, and the next run carries on", async () => {
    // @spec: docs/DECISIONS.md "so \"trigger fires at 3 am\" becomes \"returns once at the next open\" and \"on schedule\" becomes oldest-checked-first while open plus a bounded catch-up"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await seedUniverse(db, ctx.ws, 600, "w", "watch");
    expect(WATCH_CATCH_UP_MAX).toBeGreaterThan(0);
    expect(WATCH_CATCH_UP_MAX).toBeLessThan(600);
    const seen: string[] = [];
    const a = await refreshWatchList(db, refresher(seen), { ws: ctx.ws, nowMs: NOW + 30 * DAY, zone: ZONE });
    expect(a.checked.length).toBe(WATCH_CATCH_UP_MAX);
    const b = await refreshWatchList(db, refresher(seen), { ws: ctx.ws, nowMs: NOW + 30 * DAY + 60_000, zone: ZONE });
    expect(b.checked.length).toBeGreaterThan(0);
    expect(new Set([...a.checked, ...b.checked]).size).toBe(a.checked.length + b.checked.length);
  });

  it("keeps refreshing past 80% of the cap (only discovery stops there) and stops at 100%", async () => {
    // @spec: prompts/BP-25-research-extras.md "Universe discovery stops at 80% of the daily cap and watch-list refresh and research at 100%"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await capUsd(db, ctx.ws, 1);
    await addWatch(db, ctx, "a.example", 2);
    await addWatch(db, ctx, "b.example", 4);
    await spend(db, ctx.ws, 0.85);
    const seen: string[] = [];
    const past80 = await refreshWatchList(db, refresher(seen, 0.01), { ws: ctx.ws, nowMs: NOW, zone: ZONE });
    expect(past80.checked).toHaveLength(2);
    expect(past80.stopReason).toBeNull();
    await spend(db, ctx.ws, 0.2);
    const atCap = await refreshWatchList(db, refresher(seen, 0.01), { ws: ctx.ws, nowMs: NOW, zone: ZONE });
    expect(atCap.checked).toEqual([]);
    expect(atCap.stopReason).toBe("cost_cap");
  });
});

describe("BP-25 queue capacity: never more than 4 weeks of sends (F-S2-17)", () => {
  it("capacity is mailbox cap / (emails per account x contacts), about 5 a day at 30 and under 2 at 10", () => {
    // @spec: docs/spec/AGENTS.md "Capacity = mailbox cap ÷ (emails per account × contacts): about 2 a day at 10/day, about 5 a day at 30/day"
    expect(dailyNewAccounts({ mailboxCap: 30, emailsPerAccount: 6, contactsPerAccount: 1 })).toBe(5);
    expect(dailyNewAccounts({ mailboxCap: 10, emailsPerAccount: 6, contactsPerAccount: 1 })).toBeCloseTo(10 / 6, 5);
  });

  it("the active queue holds at most 4 weeks of sends", () => {
    // @spec: docs/design/STAGE_PLAYBOOKS.md "**Active queue** 50–100 accounts that are 10/10 *now* = 2–4 weeks of sends"
    const at30 = { mailboxCap: 30, emailsPerAccount: 6, contactsPerAccount: 1 };
    expect(maxActiveQueue({ ...at30, weeks: 4 })).toBe(100);
    expect(maxActiveQueue({ ...at30, weeks: 2 })).toBe(50);
    expect(maxActiveQueue({ ...at30, weeks: 6 })).toBe(100);
    expect(maxActiveQueue({ mailboxCap: 10, emailsPerAccount: 6, contactsPerAccount: 1, weeks: 4 })).toBe(33);
  });

  it("queue room is what is left after queued and awaiting_owner accounts", async () => {
    // @spec: prompts/BP-25-research-extras.md "the active queue never exceeds 4 weeks of sends"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const at30 = { mailboxCap: 30, emailsPerAccount: 6, contactsPerAccount: 1 };
    await seedUniverse(db, ctx.ws, 98, "q", "queued");
    expect(await queueRoom(db, ctx.ws, at30)).toBe(2);
    await seedUniverse(db, ctx.ws, 5, "q2", "queued");
    expect(await queueRoom(db, ctx.ws, at30)).toBe(0);
  });
});

describe("BP-25 refresh cost report from the real ledger (F-S2-17, D581)", () => {
  it("prices a 2,000-account refresh from settled refresh runs, not the AGENTS token guesses", async () => {
    // @spec: prompts/BP-25-research-extras.md "A cost report for refreshing 2,000 watch-list accounts, computed from BP-03d's real usage ledger (AGENTS §2 per-run costs are token guesses)"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await refreshRuns(db, ctx.ws, [0.003, 0.004, 0.005, 0.004]);
    const r = await refreshCostReport(db, ctx.ws, { accounts: 2000 });
    expect(r.basis).toBe("ledger");
    expect(r.runs).toBe(4);
    expect(r.perAccountUsd).toBeCloseTo(0.004, 6);
    expect(r.totalUsd).toBeCloseTo(8, 6);
    expect(r.text).toContain("$8.00");
    expect(r.text).toContain("2,000");
  });

  it("with no refresh run yet it says so instead of guessing", async () => {
    // @spec: docs/DECISIONS.md "the 2,000-account refresh cost is computed from BP-03d's real ledger, not AGENTS §2's token guesses"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const r = await refreshCostReport(db, ctx.ws, { accounts: 2000 });
    expect(r).toMatchObject({ basis: "none", runs: 0, perAccountUsd: null, totalUsd: null });
    expect(r.text).not.toContain("$10.00");
  });

  it("the report is shown before the watch list goes above 500, and 2,000 is the ceiling", async () => {
    // @spec: prompts/BP-25-research-extras.md "shown before the founder raises the watch list above 500"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    expect(WATCH_LIST_DEFAULT).toBe(500);
    expect(WATCH_LIST_MAX).toBe(2000);
    expect((await setWatchListLimit(db, ctx, { size: 500, reportSeen: false, idempotencyId: key() })).ok).toBe(true);
    expect(await setWatchListLimit(db, ctx, { size: 800, reportSeen: false, idempotencyId: key() })).toMatchObject({ ok: false, code: "cost_report_first" });
    const audits = await count(db, "select 1 from audit_log");
    expect((await setWatchListLimit(db, ctx, { size: 800, reportSeen: true, idempotencyId: key() })).ok).toBe(true);
    expect(await count(db, "select 1 from audit_log")).toBe(audits + 1);
    expect((await setWatchListLimit(db, ctx, { size: 2001, reportSeen: true, idempotencyId: key() })).ok).toBe(false);
  });
});

describe("BP-25 source rate limits as settings (SCALE.settings, D581)", () => {
  it("the published maximums are Companies House 600 per 5 minutes and EDGAR 10 per second, and defaults sit at or below them", async () => {
    // @spec: prompts/BP-25-research-extras.md "Companies House 600 per 5 minutes and EDGAR 10 per second as the published maximums (ROADMAP)"
    expect(PUBLISHED_LIMITS[CH_HOST].perMinute).toBe(120);
    expect(PUBLISHED_LIMITS[EDGAR_HOST].perMinute).toBe(600);
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const limits = await readSourceLimits(db, ctx.ws);
    for (const h of [CH_HOST, EDGAR_HOST]) expect(limits[h].perMinute).toBeLessThanOrEqual(PUBLISHED_LIMITS[h].perMinute);
  });

  it("a value above the published maximum is refused; a lower one is saved with an audit row", async () => {
    // @spec: prompts/BP-25-research-extras.md "Given a rate-limit setting above the published maximum Then it is refused"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const over = await saveSourceLimit(db, ctx, { host: CH_HOST, perMinute: 121, idempotencyId: key() });
    expect(over).toMatchObject({ ok: false, code: "above_published_limit" });
    expect(await count(db, "select 1 from source_limits")).toBe(0);
    const audits = await count(db, "select 1 from audit_log");
    expect((await saveSourceLimit(db, ctx, { host: EDGAR_HOST, perMinute: 2, idempotencyId: key() })).ok).toBe(true);
    expect((await readSourceLimits(db, ctx.ws))[EDGAR_HOST].perMinute).toBe(2);
    expect(await count(db, "select 1 from audit_log")).toBe(audits + 1);
  });

  it("the pacer spaces requests to a lower setting and refuses past the daily limit", async () => {
    // @spec: prompts/BP-25-research-extras.md "Given a lower one Then BP-03b's client paces to it"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await saveSourceLimit(db, ctx, { host: EDGAR_HOST, perMinute: 2, perDay: 3, idempotencyId: key() });
    let t = NOW;
    const at: number[] = [];
    const pacer = await createHostPacer(db, ctx.ws, { nowMs: () => t, sleep: async (ms: number) => void (t += ms) });
    for (let i = 0; i < 3; i++) {
      expect(await pacer.wait(EDGAR_HOST)).toBe("ok");
      at.push(t);
    }
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(30_000);
    expect(await pacer.wait(EDGAR_HOST)).toBe("refused");
    // another host is not slowed by EDGAR's setting
    const before = t;
    expect(await pacer.wait("press.example")).toBe("ok");
    expect(t).toBe(before);
  });

  it("BP-03b's research client waits on the pacer before each fetch and reports a refusal as host_limit", async () => {
    // @spec: prompts/BP-25-research-extras.md "stored in `source_limits` and read by BP-03b's client (`perHostLimit`)"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await saveSourceLimit(db, ctx, { host: EDGAR_HOST, perMinute: 2, perDay: 2, idempotencyId: key() });
    let t = NOW;
    const callTimes: number[] = [];
    const urls = ["https://www.sec.gov/Archives/edgar/daily-index/form.1.idx", "https://www.sec.gov/Archives/edgar/daily-index/form.2.idx", "https://www.sec.gov/Archives/edgar/daily-index/form.3.idx"];
    const { transport } = recording(urls.map((u) => fetchOk({ url: u, text: "Form D index" })));
    const timed: typeof transport = async (req) => {
      callTimes.push(t);
      return transport(req);
    };
    const cost = costBook();
    const hostPacer = await createHostPacer(db, ctx.ws, { nowMs: () => t, sleep: async (ms: number) => void (t += ms) });
    const c = createResearchClient({ db, ws: ctx.ws, transport: timed, nowMs: () => t, sleep: noSleep, reserve: cost.reserve, settle: cost.settle, hostPacer });
    for (const u of urls) c.allowUserUrl(u);
    expect((await c.fetch(urls[0])).status).toBe("stored");
    expect((await c.fetch(urls[1])).status).toBe("stored");
    expect(await c.fetch(urls[2])).toEqual({ status: "refused", reason: "host_limit" });
    expect(callTimes).toHaveLength(2);
    expect(callTimes[1] - callTimes[0]).toBeGreaterThanOrEqual(30_000);
  });
});
