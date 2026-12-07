// BP-27 acceptance (tests-first, tests-ahead draft): the stage-pattern tracker (F-S6-17, D602).
// The flag appears when at least 4 of the last 5 decided deals with confirmed outcomes passed
// through the same ordered kit stages; text by workspace stage: seed "write the playbook"
// (STAGE_PLAYBOOKS exit signal), Series A+ "consider a first sales hire"; nothing at pre-seed.
//
// Module API these tests fix:
//   @/lib/pipeline/stage-patterns  evaluateStagePatterns(db, ws, nowMs) -> flag | null (idempotent: one row per pattern + deal set)
//                                  listPatternFlags(db, ws) -> { id, pattern: KitKey[], dealIds, status, text }[] (status shown only)
//                                  actOnPatternFlag(db, ctx, { flagId, action: "write_playbook" | "dismiss", idempotencyId })
//                                    -> ActionResult<{ next: string | null }>
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, DAY, idem, setUpWorkspace, seedDecidedDeal, count, type KitKey } from "../support/kit-extras";
import { evaluateStagePatterns, listPatternFlags, actOnPatternFlag } from "@/lib/pipeline/stage-patterns";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const SAME: KitKey[] = ["discovery", "demo", "pilot", "proposal", "close"];
const SKIPS: KitKey[] = ["discovery", "proposal", "close"];

/** Deals decided one day apart, oldest first; each entry is a path or "unconfirmed:<path>". */
async function deals(d: Db, ws: string, paths: Array<KitKey[] | { path: KitKey[]; unconfirmed: true }>) {
  const ids: string[] = [];
  for (const [i, p] of paths.entries()) {
    const path = Array.isArray(p) ? p : p.path;
    const r = await seedDecidedDeal(d, ws, { domain: `deal${i}.example.com`, path, decidedAtMs: T0 + i * DAY, result: i % 2 ? "lost" : "won", unconfirmed: !Array.isArray(p) });
    ids.push(r.dealId);
  }
  return ids;
}

describe("stage-pattern tracker (F-S6-17, D602)", () => {
  // @spec: prompts/BP-27-kit-pipeline-extras.md "Given 4 of the last 5 decided deals sharing the same ordered stages Then the flag appears with the text for the workspace's stage, and not at pre-seed (F-S6-17)."
  it("seed: 4 of the last 5 share the path -> one flag, 'write the playbook', naming those 4 deals", async () => {
    db = await openMemoryDb();
    const ctx = await setUpWorkspace(db, { stage: "seed" });
    const ids = await deals(db, ctx.ws, [SAME, SAME, SKIPS, SAME, SAME]);
    const now = T0 + 10 * DAY;
    await evaluateStagePatterns(db, ctx.ws, now);
    await evaluateStagePatterns(db, ctx.ws, now + 1000); // idempotent
    const flags = await listPatternFlags(db, ctx.ws);
    expect(flags).toHaveLength(1);
    expect(flags[0].pattern).toEqual(SAME);
    expect([...flags[0].dealIds].sort()).toEqual([ids[0], ids[1], ids[3], ids[4]].sort());
    expect(flags[0].text).toMatch(/4 of (the last )?5 deals/i);
    expect(flags[0].text).toMatch(/write the playbook/i);
    expect(flags[0].text).not.toMatch(/sales hire/i);
    expect(await count(db, "select 1 from stage_pattern_flags where status = 'shown'")).toBe(1);
  });

  // @spec: prompts/BP-27-kit-pipeline-extras.md "text by workspace stage: seed \"write the playbook\" (STAGE_PLAYBOOKS exit signal), Series A+ \"consider a first sales hire\"; nothing at pre-seed (D602)."
  it("Series A+: the same data reads 'consider a first sales hire'; pre-seed: no flag", async () => {
    db = await openMemoryDb();
    const a = await setUpWorkspace(db, { stage: "series_a_plus" });
    await deals(db, a.ws, [SAME, SAME, SAME, SAME, SKIPS]);
    await evaluateStagePatterns(db, a.ws, T0 + 10 * DAY);
    const flags = await listPatternFlags(db, a.ws);
    expect(flags).toHaveLength(1);
    expect(flags[0].text).toMatch(/consider a first sales hire/i);
    await db.close();

    db = await openMemoryDb();
    const p = await setUpWorkspace(db, { stage: "pre_seed" });
    await deals(db, p.ws, [SAME, SAME, SAME, SAME, SAME]);
    await evaluateStagePatterns(db, p.ws, T0 + 10 * DAY);
    expect(await listPatternFlags(db, p.ws)).toEqual([]);
    expect(await count(db, "select 1 from stage_pattern_flags")).toBe(0);
  });

  // @spec: docs/spec/DATA_MODEL.md "| stage_pattern_flags | Stage-pattern tracker (BP-27, D600); pattern, deal ids, status (shown / acted / dismissed) | – |"
  it("3 of 5 is not enough; a deal that skips stages is a different path; only the last 5 decided deals count", async () => {
    db = await openMemoryDb();
    const ctx = await setUpWorkspace(db, { stage: "seed" });
    // Oldest two match, but the last five hold only three matches.
    await deals(db, ctx.ws, [SAME, SAME, SAME, SKIPS, SAME, SKIPS, SAME]);
    await evaluateStagePatterns(db, ctx.ws, T0 + 10 * DAY);
    expect(await listPatternFlags(db, ctx.ws)).toEqual([]);
  });

  // @spec: docs/DECISIONS.md "4 of the last 5 decided deals with confirmed outcomes passing through the same ordered kit stages"
  it("deals without confirmed outcomes are not among 'the last 5'", async () => {
    db = await openMemoryDb();
    const ctx = await setUpWorkspace(db, { stage: "seed" });
    // Three confirmed matches, then two newer deals whose outcomes were never confirmed.
    await deals(db, ctx.ws, [SKIPS, SAME, SAME, SAME, { path: SAME, unconfirmed: true }, { path: SAME, unconfirmed: true }]);
    await evaluateStagePatterns(db, ctx.ws, T0 + 10 * DAY);
    expect(await listPatternFlags(db, ctx.ws)).toEqual([]);
  });

  // @spec: prompts/BP-27-kit-pipeline-extras.md "| PATTERN.ack | Stage-pattern flag actions | Owner | Flag shown | Picks \"Write the playbook\" or \"Dismiss\" | Next step or closed | Saved | – |"
  it("Write the playbook marks it acted and returns the next step; Dismiss closes it and it does not come back for the same deals", async () => {
    db = await openMemoryDb();
    const ctx = await setUpWorkspace(db, { stage: "seed" });
    await deals(db, ctx.ws, [SAME, SAME, SAME, SAME, SAME]);
    await evaluateStagePatterns(db, ctx.ws, T0 + 10 * DAY);
    const [flag] = await listPatternFlags(db, ctx.ws);
    const audit0 = await count(db, "select 1 from audit_log");
    const r = await actOnPatternFlag(db, ctx, { flagId: flag.id, action: "write_playbook", idempotencyId: idem("pat") });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data!.next).toBeTruthy();
    expect((await db.query<{ status: string }>("select status from stage_pattern_flags where id = $1", [flag.id])).rows[0].status).toBe("acted");
    expect(await count(db, "select 1 from audit_log")).toBeGreaterThan(audit0);
    await db.close();

    db = await openMemoryDb();
    const c2 = await setUpWorkspace(db, { stage: "seed" });
    await deals(db, c2.ws, [SAME, SAME, SAME, SAME, SAME]);
    await evaluateStagePatterns(db, c2.ws, T0 + 10 * DAY);
    const [f2] = await listPatternFlags(db, c2.ws);
    expect((await actOnPatternFlag(db, c2, { flagId: f2.id, action: "dismiss", idempotencyId: idem("pat") })).ok).toBe(true);
    expect(await listPatternFlags(db, c2.ws)).toEqual([]);
    await evaluateStagePatterns(db, c2.ws, T0 + 11 * DAY);
    expect(await listPatternFlags(db, c2.ws)).toEqual([]);
    expect((await db.query<{ status: string }>("select status from stage_pattern_flags")).rows.map((x) => x.status)).toEqual(["dismissed"]);
  });
});
