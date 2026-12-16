// BP-10 tests-first (tests-ahead draft, D431): first value end to end on recorded fixtures (D430),
// sourced reasons, preview drafts that can never be queued, sites that can't be read, the
// founder-day smoke switched on, and the stage switch right after first value (D170).
//
// Module API these tests fix (BP-10):
//   @/lib/first-value/run  FIRST_VALUE_TARGET = 3 (the placeholder footer is @/lib/compliance/footer PREVIEW_FOOTER, D433)
//                          runFirstValue(db, ctx, { siteUrl, stage, nowMs: () => number, research: ResearchClient, sources: SourceReader,
//                                                   model: Transport, onAccount?: (a: FirstValueAccount) => void, idempotencyId })
//                            -> { accounts: FirstValueAccount[]; read: string[]; couldNotRead: Array<{ url; reason }>; message: string | null; budgetUsd: number }
//                          FirstValueAccount = { accountId; sequenceId; name; rank; reasons: Array<{ text; sourceUrl; quote }>;
//                                                draft: { subject; body; footer: string; preview: true } }
//                          firstValueView(db, { ws }) -> { accounts: Array<{ accountId; rank; rechecking: boolean; reasons: Array<{ text; sourceUrl; quote; stage }> }> }
//   tooling/first-value-live.mjs  the live benchmark Alicia runs: prints its budget first, refuses without her key (exit ≠ 0)
//   Benchmark set and fixtures: tests/first_value/ (harness.ts, companies.json, fixtures/<slug>/)
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { openMemoryDb, type Db } from "../support/db";
import { ownerCtx, idem, count } from "../support/outreach";
import { approveSequence } from "../support/seams";
import { createFakeResearch, type ResearchWorld } from "../support/contracts/research";
import { loadCompanies, hasFixture, loadFixture, fixtureResearch, fixtureModel, p90, FIVE_MINUTES_MS, type FakeClock } from "../first_value/harness";
import { runFirstValue, firstValueView, FIRST_VALUE_TARGET } from "@/lib/first-value/run";
// D433: the preview placeholder already exists as BP-07's PREVIEW_FOOTER (one definition, CC-09).
import { PREVIEW_FOOTER } from "@/lib/compliance/footer";
import { switchStage } from "@/lib/stage/actions";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const START = Date.parse("2026-12-07T17:00:00.000Z");

async function runFixture(slug: string) {
  const c = loadCompanies().find((x) => x.slug === slug)!;
  const f = loadFixture(slug);
  const clock: FakeClock = { now: START };
  const r = fixtureResearch(f.world, clock);
  const d = await openMemoryDb();
  const firstAt: number[] = [];
  const out = await runFirstValue(d, await ownerCtx(d), {
    siteUrl: c.url,
    stage: c.benchmarkStage,
    nowMs: () => clock.now,
    research: r.client,
    sources: r.sources,
    model: fixtureModel(f.model, clock),
    onAccount: () => firstAt.push(clock.now - START),
    idempotencyId: idem("fv"),
  });
  return { db: d, out, f, elapsedMs: clock.now - START, firstAt };
}

describe("BP-10 the 20-company benchmark on recorded fixtures (F-S1-06, D430)", () => {
  it("the benchmark set is 20 public companies across every stage, each with a recorded fixture", () => {
    // @spec: prompts/BP-10-first-value.md "`tests/first_value/`: 20 public companies of different stages and industries (no private data), recorded fixtures for CI"
    const cs = loadCompanies();
    expect(cs.length).toBe(20);
    expect(new Set(cs.map((c) => c.benchmarkStage))).toEqual(new Set(["pre_seed", "seed", "series_a_plus"]));
    expect(new Set(cs.map((c) => c.industry)).size).toBeGreaterThanOrEqual(15);
    for (const c of cs) expect({ slug: c.slug, url: c.url.startsWith("https://"), fixture: hasFixture(c.slug) }).toEqual({ slug: c.slug, url: true, fixture: true });
  });

  it(
    "p90 time to 3 ranked accounts with drafts is under 5 minutes, and 20 of 20 give 3 accounts or a plain reason; the first account arrives before the rest",
    { timeout: 300_000 },
    async () => {
      // @spec: prompts/BP-10-first-value.md "Fixture benchmark, 20 companies: p90 time to 3 ranked accounts with drafts is under 5 minutes"
      const times: number[] = [];
      for (const c of loadCompanies()) {
        const r = await runFixture(c.slug);
        try {
          const ok = r.out.accounts.length >= FIRST_VALUE_TARGET && r.out.accounts.slice(0, 3).every((a) => a.draft.body.length > 0);
          expect({ slug: c.slug, okOrReason: ok || (r.out.message ?? "").length > 20 }).toEqual({ slug: c.slug, okOrReason: true });
          if (ok) times.push(r.elapsedMs);
          if (r.firstAt.length >= 2) expect(r.firstAt[0]).toBeLessThan(r.firstAt[r.firstAt.length - 1]);
          expect(r.out.accounts.map((a) => a.rank)).toEqual(r.out.accounts.map((_, i) => i + 1));
        } finally {
          await r.db.close();
        }
      }
      expect(times.length).toBeGreaterThan(0);
      expect(p90(times)).toBeLessThan(FIVE_MINUTES_MS);
    },
  );

  it("the live script prints its budget before anything else and refuses to start without the founder's own key", () => {
    // @spec: prompts/BP-10-first-value.md "a live benchmark script that prints its hard budget first and refuses to start without the founder's own key (R37)"
    const script = path.join(ROOT, "tooling", "first-value-live.mjs");
    expect(existsSync(script)).toBe(true);
    const env = { ...process.env };
    for (const k of Object.keys(env)) if (/anthropic|claude/i.exec(k)) delete env[k];
    const r = spawnSync(process.execPath, [script], { env, encoding: "utf8", timeout: 30_000 });
    expect(r.status).not.toBe(0);
    const out = `${r.stdout}${r.stderr}`;
    expect(out).toMatch(/\$\s?\d/);
    const budgetAt = out.search(/budget/i);
    const keyAt = out.search(/key/i);
    expect(budgetAt).toBeGreaterThan(-1);
    expect(keyAt).toBeGreaterThan(budgetAt);
  });
});

describe("BP-10 every reason is sourced (GC-F4)", () => {
  it(
    "every reason shown links to a recorded page that resolves and contains its quote, and there are at least 2 per account",
    { timeout: 300_000 },
    async () => {
      // @spec: prompts/BP-10-first-value.md "Every reason's source URL resolves and the quote is on the page (F-S1-06, GC-F4)."
      for (const c of loadCompanies()) {
        const r = await runFixture(c.slug);
        try {
          for (const a of r.out.accounts) {
            expect({ slug: c.slug, account: a.name, reasons: a.reasons.length >= 2 }).toEqual({ slug: c.slug, account: a.name, reasons: true });
            for (const reason of a.reasons) {
              const page = r.f.world.pages.find((p) => p.url === reason.sourceUrl);
              expect({ url: reason.sourceUrl, resolves: page?.outcome === "ok" }).toEqual({ url: reason.sourceUrl, resolves: true });
              expect({ url: reason.sourceUrl, quoteOnPage: !!page && reason.quote.length > 0 && page.text.includes(reason.quote) }).toEqual({ url: reason.sourceUrl, quoteOnPage: true });
            }
          }
        } finally {
          await r.db.close();
        }
      }
    },
  );
});

describe("BP-10 preview drafts never send (F-S3-02 re-test)", () => {
  it("a first-value draft carries the placeholder footer and cannot be approved or queued", async () => {
    // @spec: prompts/BP-10-first-value.md "Anyone trying to queue or approve a first-value draft is refused until the real footer exists (F-S3-02 re-test)."
    const slug = loadCompanies()[0].slug;
    const r = await runFixture(slug);
    db = r.db;
    expect(PREVIEW_FOOTER).toContain("added at setup");
    const a = r.out.accounts[0];
    expect(a.draft.preview).toBe(true);
    expect(a.draft.footer).toContain(PREVIEW_FOOTER);
    const ctx = await ownerCtx(db);
    const res = await approveSequence(db, ctx, { sequenceId: a.sequenceId, version: 1, idempotencyId: idem("approve") });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.message).toMatch(/footer/i);
    expect(await count(db, "select count(*)::int as n from sends")).toBe(0);
  });
});

describe("BP-10 sites that can't be read (scope: slow, robots, one-page, services)", () => {
  const ctxRun = async (world: ResearchWorld, siteUrl: string) => {
    db = await openMemoryDb();
    const clock: FakeClock = { now: START };
    const subject = createFakeResearch(world);
    const noModel = async () => ({ status: 500, headers: {}, body: { type: "error", error: { type: "api_error", message: "no model in this test" } } });
    return runFirstValue(db, await ownerCtx(db), {
      siteUrl,
      stage: "seed",
      nowMs: () => clock.now,
      research: subject.client,
      sources: subject.sources,
      model: noModel,
      idempotencyId: idem("fv"),
    });
  };

  it("a site that blocks robots: says what it could not read, and plainly why it found nothing", async () => {
    // @spec: prompts/BP-10-first-value.md "A site that blocks robots or is a one-page site: first value says what it could and could not read and still shows what it found, or says plainly why it found nothing."
    const url = "https://blocked.example.test";
    const r = await ctxRun({ searches: [], pages: [{ url, text: "", outcome: "blocked" }] }, url);
    expect(r.couldNotRead.map((x) => x.url)).toContain(url);
    for (const x of r.couldNotRead) expect(x.reason.length).toBeGreaterThan(0);
    if (r.accounts.length === 0) expect((r.message ?? "").length).toBeGreaterThan(20);
    expect(r.message ?? "").not.toMatch(/error|exception|undefined|null/i);
  });

  it("a one-page site: lists the page it read", async () => {
    // @spec: prompts/BP-10-first-value.md "a one-page site"
    const url = "https://onepage.example.test";
    const r = await ctxRun({ searches: [], pages: [{ url, text: "Acme Onepage. We help dental clinics book patients by text. Contact us.", outcome: "ok" }] }, url);
    expect(r.read).toContain(url);
    expect(r.accounts.length > 0 || (r.message ?? "").length > 20).toBe(true);
  });
});

describe("BP-10 founder-day smoke is switched on (BR-12)", () => {
  it("the founder-day rung is activated by BP-10 and has a Playwright spec to run", () => {
    // @spec: prompts/BP-10-first-value.md "The founder-day smoke passes end to end on the production build and runs in every later `verify:full`."
    const rungs = JSON.parse(readFileSync(path.join(ROOT, "tooling", "rungs.json"), "utf8")) as { rungs: Array<{ name: string; activatedBy?: string }> };
    const list = rungs.rungs;
    expect(list.find((r) => r.name === "founder-day")?.activatedBy).toBe("BP-10");
    const dir = path.join(ROOT, "tests", "e2e", "founder-day");
    expect(readdirSync(dir).some((f) => f.endsWith(".spec.ts"))).toBe(true);
  });
});

describe("BP-10 stage switch right after first value (D170)", () => {
  it("after switching stage, every reason on screen is checked for the new stage; none is stale", async () => {
    // @spec: prompts/BP-10-first-value.md "its extra Tier 2 hardening (stage-switch re-rank, slow sites, services company) moves to docs/HARDENING_BACKLOG.md and is dropped unless already passing"
    const c = loadCompanies().find((x) => x.benchmarkStage === "seed")!;
    const r = await runFixture(c.slug);
    db = r.db;
    const ctx = await ownerCtx(db);
    expect((await switchStage(db, ctx, { to: "series_a_plus", idempotencyId: idem("switch") })).ok).toBe(true);
    const view = await firstValueView(db, { ws: ctx.ws });
    for (const a of view.accounts) {
      if (a.rechecking) {
        expect(a.reasons).toEqual([]);
      } else {
        for (const reason of a.reasons) expect({ account: a.accountId, stage: reason.stage }).toEqual({ account: a.accountId, stage: "series_a_plus" });
      }
    }
  });
});
