// BP-05b tests-first (tests-ahead draft): the account list (F-S2-02) and ranking in words
// (F-S2-03).
//
// Module API these tests fix for the builder:
//   @/lib/accounts/list
//     listAccounts(db, ws, { segmentId?, sort?, filter?, locale? }) -> { rows: AccountRow[], total }
//       sort   = { key: SortKey, dir: "asc" | "desc" }; no sort = rank order (default, fit first)
//       SortKey = "company" | "fit" | "reason" | "signal" | "strength" | "last_contacted" | "owner" | "stage_track"
//       filter = { owner?: "you" | "unassigned", tier?: "A"|"B"|"C"|"D",
//                  strength?: "Strong" | "Some" | "None", lastContacted?: "never" | "last_30_days" | "over_30_days" }
//       AccountRow = { accountId, company, fitLabel ("Meets N of 10 ..."), requiredLabel (pre-seed
//                      "Required n of n", else null), reason, signal (word or null),
//                      strength ("Strong" | "Some" | "None"), lastContacted (ISO or null),
//                      owner ("You" | "Unassigned"), stageTrack, tier, why: [string, string, string] }
//     rankAccounts(db, ws, { segmentId? }) -> { accountId, why }[] in rank order
//   Ranking (AGENTS §9 "Daily ranking", STAGE_PLAYBOOKS §3): verified (met, fresh) count, then
//   freshness (newest met evidence), then the stage's trigger criterion ("Why now": pre-seed #9,
//   seed #7, Series A+ #4, AGENTS §4); no number is shown for match or confidence.
//   Evidence strength (F-S2-07): Strong = met evidence from 2+ independent hosts, Some = 1, None = 0.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { addAccount, addSegment, idem, seedFirstTouch, seedWorkspace, daysAgo, SCORE_WORDS } from "../support/accounts";
import type { CheckSpec } from "../support/research-engine";
import { listAccounts, rankAccounts } from "@/lib/accounts/list";
import { switchStage } from "@/lib/stage/actions";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const metN = (n: number, ageDays = 5): CheckSpec[] => [
  ...Array.from({ length: n }, () => ({ state: "met" as const, ageDays })),
  ...Array(10 - n).fill("unknown"),
];
/** n met at seed, with the trigger criterion #7 met or unknown (and the rest filled to n). */
function seedChecks(n: number, trigger: boolean, ageDays = 5): CheckSpec[] {
  const out: CheckSpec[] = Array(10).fill("unknown");
  let left = n;
  if (trigger) {
    out[6] = { state: "met", ageDays };
    left--;
  }
  for (let i = 0; i < 10 && left > 0; i++) {
    if (i === 6) continue;
    out[i] = { state: "met", ageDays };
    left--;
  }
  return out;
}
const companies = (rows: { company: string }[]) => rows.map((r) => r.company);
const ids = (rows: { accountId: string }[]) => rows.map((r) => r.accountId);

describe("BP-05b ranking (F-S2-03)", () => {
  it("the default order is fit first: more verified criteria rank higher", async () => {
    // @spec: docs/design/SCREENS_SPEC.md §5 "The default sort is fit, highest first"; prompt scope "order from verified count"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await addAccount(db, ctx, { domain: "five.example", name: "Five", checks: metN(5) });
    await addAccount(db, ctx, { domain: "nine.example", name: "Nine", checks: metN(9) });
    await addAccount(db, ctx, { domain: "seven.example", name: "Seven", checks: metN(7) });
    const { rows, total } = await listAccounts(db, ctx.ws);
    expect(total).toBe(3);
    expect(companies(rows)).toEqual(["Nine", "Seven", "Five"]);
    expect(rows.map((r) => r.fitLabel.match(/^Meets (\d+) of 10/)?.[1])).toEqual(["9", "7", "5"]);
    expect(ids(await rankAccounts(db, ctx.ws))).toEqual(ids(rows));
  });

  it("stale evidence does not count: a met criterion past its window ranks as unknown", async () => {
    // @spec: docs/spec/DATA_MODEL.md §3b account_fit "stale criteria count as unknown"; prompt scope "verified count"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await addAccount(db, ctx, { domain: "stale.example", name: "Stale", checks: [...Array(6).fill("met"), "met_stale", "met_stale", "met_stale", "unknown"] });
    await addAccount(db, ctx, { domain: "fresh.example", name: "Fresh", checks: metN(7) });
    const { rows } = await listAccounts(db, ctx.ws);
    expect(companies(rows)).toEqual(["Fresh", "Stale"]);
    expect(rows[1].fitLabel).toMatch(/^Meets 6 of 10/);
  });

  it("tie on verified count: fresher evidence ranks first", async () => {
    // @spec: AGENTS §9 "Daily ranking ... verified count, then freshness, then trigger"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await addAccount(db, ctx, { domain: "older.example", name: "Older", checks: seedChecks(7, true, 40) });
    await addAccount(db, ctx, { domain: "newer.example", name: "Newer", checks: seedChecks(7, true, 2) });
    expect(companies((await listAccounts(db, ctx.ws)).rows)).toEqual(["Newer", "Older"]);
  });

  it("tie on count and freshness: the account with the stage's trigger (seed #7) ranks first", async () => {
    // @spec: AGENTS §9 "then trigger"; STAGE_PLAYBOOKS §3 stage tie-break; AGENTS §4 seed "Why now" = criterion 7
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await addAccount(db, ctx, { domain: "notrigger.example", name: "No trigger", checks: seedChecks(7, false, 5) });
    await addAccount(db, ctx, { domain: "trigger.example", name: "Trigger", checks: seedChecks(7, true, 5) });
    expect(companies((await listAccounts(db, ctx.ws)).rows)).toEqual(["Trigger", "No trigger"]);
  });

  it("a full tie is ordered predictably (by company name), the same on every call", async () => {
    // @spec: prompt scope "Be ambitious inside the scope: ... ties"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    for (const n of ["Gamma", "alpha", "Beta"]) await addAccount(db, ctx, { domain: `${n.toLowerCase()}.example`, name: n, checks: seedChecks(6, true, 5) });
    const a = companies((await listAccounts(db, ctx.ws)).rows);
    const b = companies((await listAccounts(db, ctx.ws)).rows);
    expect(a).toEqual(["alpha", "Beta", "Gamma"]);
    expect(b).toEqual(a);
  });

  it("each row's \"Why this rank\" gives its top 3 reasons in words; no number for match or confidence", async () => {
    // @spec: prompts/BP-05b-accounts-screens.md AT3 "each shows its top 3 reasons in words"; critical "never a hidden number shown to the founder"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await addAccount(db, ctx, { domain: "trigger.example", name: "Trigger", checks: seedChecks(8, true, 3), signal: "hiring" });
    await addAccount(db, ctx, { domain: "bare.example", name: "Bare", checks: metN(0) });
    const ranked = await rankAccounts(db, ctx.ws);
    expect(ranked).toHaveLength(2);
    for (const r of ranked) {
      expect(r.why).toHaveLength(3);
      expect(new Set(r.why).size).toBe(3);
      for (const reason of r.why) {
        expect(reason.trim().length).toBeGreaterThan(3);
        expect(reason).not.toMatch(SCORE_WORDS);
        expect(reason).toMatch(/[a-z]{3,}/i); // words, not a number
      }
    }
    const top = ranked[0].why;
    expect(top[0]).toMatch(/Meets 8 of 10/); // the verified count leads
    expect(top.join(" ")).toMatch(/hiring|why now|trigger/i); // its trigger is named
    expect((await listAccounts(db, ctx.ws)).rows[0].why).toEqual(top);
  });
});

describe("BP-05b account list (F-S2-02)", () => {
  async function fixture(d: Db) {
    const ctx = await seedWorkspace(d, "seed");
    const seg = await addSegment(d, ctx.ws, { hypothesis: "Seed fintechs" });
    const owner = await d.query<{ user_id: string | null; id: string }>("select id, user_id from memberships where role = 'owner' limit 1");
    let uid = owner.rows[0].user_id;
    if (!uid) {
      uid = "00000000-0000-4000-8000-0000000000aa";
      await d.raw.query("update memberships set user_id = $2 where id = $1", [owner.rows[0].id, uid]);
    }
    const a = await addAccount(d, ctx, { domain: "anvil.example", name: "Anvil", segmentId: seg, checks: metN(9), secondHost: true, signal: "funding", tier: "A" });
    const b = await addAccount(d, ctx, { domain: "birch.example", name: "Birch", segmentId: seg, checks: metN(7), signal: "hiring", tier: "B" });
    const c = await addAccount(d, ctx, { domain: "cobalt.example", name: "Cobalt", segmentId: seg, checks: metN(0), tier: "D" });
    await d.raw.query("update accounts set owner_user_id = $2 where id = any($1)", [[a, b], uid]);
    await seedFirstTouch(d, ctx.ws, a, daysAgo(3));
    await seedFirstTouch(d, ctx.ws, b, daysAgo(45));
    return { ctx, seg, a, b, c };
  }

  it("each row shows company, fit in words, reason, signal, evidence strength, last contacted, owner and stage track", async () => {
    // @spec: FEATURES F-S2-02 "table with reason to reach out, signal, evidence strength, last contacted, owner"; prompt scope account list columns
    db = await openMemoryDb();
    const f = await fixture(db);
    const { rows } = await listAccounts(db, f.ctx.ws, { segmentId: f.seg });
    const byName = Object.fromEntries(rows.map((r) => [r.company, r]));
    expect(byName.Anvil.fitLabel).toMatch(/^Meets 9 of 10/);
    expect(byName.Anvil.strength).toBe("Strong"); // 2 independent hosts
    expect(byName.Birch.strength).toBe("Some"); // one host
    expect(byName.Cobalt.strength).toBe("None");
    expect(byName.Anvil.signal ?? "").toMatch(/funding/i);
    expect(byName.Birch.signal ?? "").toMatch(/hiring/i);
    expect(byName.Cobalt.signal).toBeNull();
    expect(byName.Anvil.lastContacted).not.toBeNull();
    expect(byName.Cobalt.lastContacted).toBeNull();
    expect(byName.Anvil.owner).toBe("You");
    expect(byName.Cobalt.owner).toBe("Unassigned");
    for (const r of rows) {
      expect(typeof r.reason).toBe("string");
      expect(r.reason.length).toBeGreaterThan(0);
      expect(r.stageTrack.length).toBeGreaterThan(0);
      expect(r.requiredLabel).toBeNull(); // seed: no "Required n of n"
      for (const t of [r.fitLabel, r.reason, r.signal ?? "", r.strength, r.stageTrack, ...r.why]) expect(t).not.toMatch(SCORE_WORDS);
    }
  });

  it("pre-seed rows add \"Required n of n\"", async () => {
    // @spec: prompts/BP-05b-accounts-screens.md critical "plus \"Required n of n\" at pre-seed"; UI_COPY "Pre-seed adds \"Required 3 of 3\""
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "pre_seed"); // required #1, #4, #6 (AGENTS §4)
    await addAccount(db, ctx, { domain: "req.example", name: "Req", checks: ["met", "unknown", "unknown", "met", "unknown", "unknown", "unknown", "unknown", "unknown", "unknown"] });
    const [row] = (await listAccounts(db, ctx.ws)).rows;
    expect(row.fitLabel).toMatch(/^Meets 2 of 10/);
    expect(row.requiredLabel).toBe("Required 2 of 3");
  });

  const SORTS: { key: string; asc: string[] }[] = [
    { key: "company", asc: ["Anvil", "Birch", "Cobalt"] },
    { key: "fit", asc: ["Cobalt", "Birch", "Anvil"] },
    { key: "strength", asc: ["Cobalt", "Birch", "Anvil"] }, // None < Some < Strong
    { key: "last_contacted", asc: ["Cobalt", "Birch", "Anvil"] }, // never, then oldest first
  ];
  for (const s of SORTS) {
    it(`sorting by ${s.key} orders the rows, and desc reverses it`, async () => {
      // @spec: prompts/BP-05b-accounts-screens.md AT2 "When any column is sorted ... Then the order ... changes accordingly"; LIST.sort
      db = await openMemoryDb();
      const f = await fixture(db);
      const asc = await listAccounts(db, f.ctx.ws, { sort: { key: s.key as never, dir: "asc" } });
      const desc = await listAccounts(db, f.ctx.ws, { sort: { key: s.key as never, dir: "desc" } });
      expect(companies(asc.rows)).toEqual(s.asc);
      expect(companies(desc.rows)).toEqual([...s.asc].reverse());
    });
  }

  for (const key of ["reason", "signal", "owner", "stage_track"]) {
    it(`sorting by ${key} is accepted and stable (every column sorts)`, async () => {
      // @spec: FEATURES F-S2-02 "Sort and filter on every column"
      db = await openMemoryDb();
      const f = await fixture(db);
      const a = await listAccounts(db, f.ctx.ws, { sort: { key: key as never, dir: "asc" } });
      const b = await listAccounts(db, f.ctx.ws, { sort: { key: key as never, dir: "asc" } });
      expect(a.total).toBe(3);
      expect(companies(a.rows)).toEqual(companies(b.rows));
      const d = await listAccounts(db, f.ctx.ws, { sort: { key: key as never, dir: "desc" } });
      expect(new Set(companies(d.rows))).toEqual(new Set(companies(a.rows)));
    });
  }

  it("an unknown sort key is refused, not silently ignored", async () => {
    // @spec: docs/STANDARDS.md validate inputs at the boundary
    db = await openMemoryDb();
    const f = await fixture(db);
    await expect(listAccounts(db, f.ctx.ws, { sort: { key: "score" as never, dir: "asc" } })).rejects.toThrow();
  });

  const FILTERS: { filter: Record<string, string>; want: string[] }[] = [
    { filter: { owner: "you" }, want: ["Anvil", "Birch"] },
    { filter: { owner: "unassigned" }, want: ["Cobalt"] },
    { filter: { tier: "A" }, want: ["Anvil"] },
    { filter: { strength: "Some" }, want: ["Birch"] },
    { filter: { strength: "None" }, want: ["Cobalt"] },
    { filter: { lastContacted: "never" }, want: ["Cobalt"] },
    { filter: { lastContacted: "last_30_days" }, want: ["Anvil"] },
    { filter: { lastContacted: "over_30_days" }, want: ["Birch"] },
    { filter: { owner: "you", strength: "Strong" }, want: ["Anvil"] },
    { filter: { tier: "C" }, want: [] },
  ];
  for (const f0 of FILTERS) {
    it(`filter ${JSON.stringify(f0.filter)} keeps exactly ${JSON.stringify(f0.want)} and reports the count`, async () => {
      // @spec: prompts/BP-05b-accounts-screens.md LIST.filter "(owner, tier, strength, last contacted) | Rows filtered; count shown"
      db = await openMemoryDb();
      const f = await fixture(db);
      const r = await listAccounts(db, f.ctx.ws, { filter: f0.filter as never });
      expect(companies(r.rows)).toEqual(f0.want);
      expect(r.total).toBe(f0.want.length);
    });
  }

  it("a segment tab lists only that segment's accounts", async () => {
    // @spec: prompts/BP-05b-accounts-screens.md ACCTS.tab "That segment's board and list"
    db = await openMemoryDb();
    const f = await fixture(db);
    const other = await addSegment(db, f.ctx.ws, { hypothesis: "Clinics" });
    await addAccount(db, f.ctx, { domain: "delta.example", name: "Delta", segmentId: other, checks: metN(3) });
    expect(companies((await listAccounts(db, f.ctx.ws, { segmentId: other })).rows)).toEqual(["Delta"]);
    expect((await listAccounts(db, f.ctx.ws, { segmentId: f.seg })).total).toBe(3);
  });

  it("a suppressed account is not listed for outreach ranking", async () => {
    // @spec: docs/spec/DATA_MODEL.md §2 account_status suppressed; GUARDRAILS opt-outs immediate everywhere
    db = await openMemoryDb();
    const f = await fixture(db);
    await db.raw.query("set session_replication_role = replica");
    await db.raw.query("update accounts set status = 'suppressed' where id = $1", [f.c]);
    await db.raw.query("set session_replication_role = origin");
    expect(ids(await rankAccounts(db, f.ctx.ws))).not.toContain(f.c);
    expect(ids(await rankAccounts(db, f.ctx.ws))).toContain(f.a);
  });

  it("a stage switch while the list is open: the next read uses the new stage's rubric without error", async () => {
    // @spec: prompt scope "Be ambitious inside the scope: ... a stage switch while the list is open"
    db = await openMemoryDb();
    const f = await fixture(db);
    expect((await switchStage(db, f.ctx, { to: "series_a_plus", idempotencyId: idem("sw") })).ok).toBe(true);
    const { rows, total } = await listAccounts(db, f.ctx.ws);
    expect(total).toBe(3);
    for (const r of rows) {
      expect(r.fitLabel).toMatch(/^Meets \d+ of 10/);
      expect(r.why).toHaveLength(3);
    }
  });
});
