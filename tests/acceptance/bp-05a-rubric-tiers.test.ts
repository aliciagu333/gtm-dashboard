// BP-05a tests-first (tests-ahead draft): the rubric engine ("Meets N of 10" counted by code
// from criterion_checks), the account_fit view, founder overrides, tiers A–D (F-S2-16,
// F-S2-20, GC-J3) and the Account state machine (DATA_MODEL §4, D169).
//
// Module API these tests fix (the builder implements it):
//   @/lib/research/accounts  upsertAccount(db, ctx, { domain, name, registryId?, idempotencyId })
//                              -> ActionResult<{ accountId, created }>
//   @/lib/research/rubric    fitOf(db, accountId) -> { met, unknown, requiredMet, requiredTotal, label }
//                            fitLabel({ met, unknown }) -> "Meets 9 of 10 · 1 unknown"
//                            overrideCriterion(db, ctx, { accountId, position, state, note, idempotencyId })
//   @/lib/research/tiers     tierFor({ gatesPass, met, requiredMet, triggerAgeDays, regulation }) -> "A"|"B"|"C"|"D"
//                            retierAccount(db, ws, accountId) -> tier (reads the view and the
//                            stage's trigger criterion: pre-seed #9, seed #7, Series A+ #4, AGENTS §4 "Why now")
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { ALL_MET, NINE_AND_STALE, completeStep0, count, idem, setChecks, withStage, type CheckSpec } from "../support/research-engine";
import { upsertAccount } from "@/lib/research/accounts";
import { fitOf, fitLabel, overrideCriterion } from "@/lib/research/rubric";
import { tierFor, retierAccount } from "@/lib/research/tiers";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

async function account(d: Db, ctx: Awaited<ReturnType<typeof withStage>>, domain = "acme.example"): Promise<string> {
  const r = await upsertAccount(d, ctx, { domain, name: domain.split(".")[0], idempotencyId: idem("acct") });
  if (!r.ok || !r.data) throw new Error(`account ${domain}: ${r.ok ? "no data" : r.message}`);
  return r.data.accountId;
}

describe("BP-05a Meets N of 10 (acceptance 3, F-S2-16)", () => {
  it("10 criteria with resolving sources inside their windows: 'Meets 10 of 10'", async () => {
    // @spec: prompts/BP-05a-research-engine.md "Given an account whose 10 criteria all have resolving sources inside their windows Then"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = await account(db, ctx);
    await setChecks(db, ctx.ws, a, ALL_MET);
    const fit = await fitOf(db, a);
    expect(fit).toMatchObject({ met: 10, unknown: 0 });
    expect(fit.label).toBe("Meets 10 of 10");
  });

  it("one source past its window: 'Meets 9 of 10 · 1 unknown' (stale counts as unknown)", async () => {
    // @spec: prompts/BP-05a-research-engine.md "Given an account whose 10 criteria all have resolving sources inside their windows Then"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = await account(db, ctx);
    await setChecks(db, ctx.ws, a, NINE_AND_STALE);
    const fit = await fitOf(db, a);
    expect(fit).toMatchObject({ met: 9, unknown: 1 });
    expect(fit.label).toBe("Meets 9 of 10 · 1 unknown");
  });

  it("a met check with no card can never be stored (state = unknown or claim_id not null)", async () => {
    // @spec: docs/spec/DATA_MODEL.md "C: state = unknown or claim_id not null"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = await account(db, ctx);
    const crit = (await db.query<{ id: string }>("select c.id from icp_criteria c join agent_configs g on g.rubric_id = c.rubric_id where g.workspace_id = $1 order by c.position limit 1", [ctx.ws])).rows[0].id;
    await expect(
      db.raw.query("insert into criterion_checks (workspace_id, account_id, criterion_id, state, claim_id) values ($1, $2, $3, 'met', null)", [ctx.ws, a, crit]),
    ).rejects.toThrow();
  });

  it("expires_at is set by the database from the source date and the criterion's window", async () => {
    // @spec: docs/spec/DATA_MODEL.md "T: expires_at = source_date + freshness_days"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = await account(db, ctx);
    await setChecks(db, ctx.ws, a, ["met"]);
    const r = await db.query<{ ok: boolean }>(
      `select (k.expires_at = k.source_date + make_interval(days => c.freshness_days)) as ok
         from criterion_checks k join icp_criteria c on c.id = k.criterion_id where k.account_id = $1`,
      [a],
    );
    expect(r.rows).toEqual([{ ok: true }]);
  });

  it("account_fit returns integers only, never a percentage or score", async () => {
    // @spec: docs/spec/DATA_MODEL.md "returns integers only"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = await account(db, ctx);
    await setChecks(db, ctx.ws, a, ALL_MET);
    const cols = await db.query<{ c: string; t: string }>(
      "select column_name as c, data_type as t from information_schema.columns where table_name = 'account_fit' order by column_name",
    );
    expect(cols.rows.length).toBeGreaterThan(0);
    for (const col of cols.rows) {
      expect(col.c).not.toMatch(/score|pct|percent|ratio|confidence|probability/);
      if (col.c !== "account_id" && col.c !== "workspace_id") expect(["integer", "bigint", "smallint"]).toContain(col.t);
    }
  });

  for (const [n, u, want] of [
    [7, 0, "Meets 7 of 10"],
    [7, 2, "Meets 7 of 10 · 2 unknown"],
    [0, 10, "Meets 0 of 10 · 10 unknown"],
  ] as const) {
    it(`fitLabel(${n}, ${u}) = "${want}"`, () => {
      // @spec: docs/design/STAGE_PLAYBOOKS.md "Meets 7 of 10 · 2 unknown"
      expect(fitLabel({ met: n, unknown: u })).toBe(want);
      expect(fitLabel({ met: n, unknown: u })).not.toMatch(/%/);
    });
  }
});

describe("BP-05a tiers (acceptance 5–7, F-S2-20, GC-J3)", () => {
  const base = { gatesPass: true, requiredMet: true, regulation: false };
  it("N ≥ 7, gates pass, trigger 12 days old: tier A", () => {
    // @spec: prompts/BP-05a-research-engine.md "Given N ≥ 7, gates pass and a trigger 12 days old Then tier A; Given the same with a"
    expect(tierFor({ ...base, met: 7, triggerAgeDays: 12 })).toBe("A");
  });
  it("same with a 45-day-old trigger: tier B", () => {
    // @spec: prompts/BP-05a-research-engine.md "Given N ≥ 7, gates pass and a trigger 12 days old Then tier A; Given the same with a"
    expect(tierFor({ ...base, met: 7, triggerAgeDays: 45 })).toBe("B");
  });
  it("a regulation trigger stays fresh for 90 days", () => {
    // @spec: docs/spec/GUARDRAILS_CODE.md "≤30 days old (90 for regulation, L)"
    expect(tierFor({ ...base, met: 8, triggerAgeDays: 60, regulation: true })).toBe("A");
    expect(tierFor({ ...base, met: 8, triggerAgeDays: 91, regulation: true })).toBe("B");
  });
  it("the 30-day edge: 30 days is fresh, 31 is not", () => {
    // @spec: docs/spec/GUARDRAILS_CODE.md "≤30 days"
    expect(tierFor({ ...base, met: 7, triggerAgeDays: 30 })).toBe("A");
    expect(tierFor({ ...base, met: 7, triggerAgeDays: 31 })).toBe("B");
  });
  it("no trigger at all: B at N ≥ 7", () => {
    // @spec: docs/design/STAGE_PLAYBOOKS.md "B = N ≥ 7, no trigger"
    expect(tierFor({ ...base, met: 9, triggerAgeDays: null })).toBe("B");
  });
  it("N = 6 or 5: tier C; N = 4: tier D", () => {
    // @spec: prompts/BP-05a-research-engine.md "Given N = 6 Then tier C; Given N = 4 Then tier D"
    expect(tierFor({ ...base, met: 6, triggerAgeDays: 3 })).toBe("C");
    expect(tierFor({ ...base, met: 5, triggerAgeDays: 3 })).toBe("C");
    expect(tierFor({ ...base, met: 4, triggerAgeDays: 3 })).toBe("D");
  });
  it("a missing required criterion is never tier A or B, however many others are met", () => {
    // @spec: prompts/BP-05a-research-engine.md "Given a pre-seed account missing a required criterion When tiered Then it is never tier A"
    for (const met of [7, 8, 9]) {
      expect(["A", "B"]).not.toContain(tierFor({ ...base, met, requiredMet: false, triggerAgeDays: 2 }));
    }
  });
  it("failed gates are never tier A or B", () => {
    // @spec: docs/design/STAGE_PLAYBOOKS.md "A = gates pass, N ≥ 7, fresh trigger"
    expect(["A", "B"]).not.toContain(tierFor({ ...base, gatesPass: false, met: 9, triggerAgeDays: 2 }));
  });

  it("in the database: a 45-day-old trigger still counts toward N but the account is tier B (GC-J3)", async () => {
    // @spec: docs/spec/GUARDRAILS_CODE.md "still counts as met"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed"); // seed: trigger is criterion 7 (≤90 days)
    const a = await account(db, ctx);
    const spec: CheckSpec[] = ["met", "met", "met", "met", "met", "met", { state: "met", ageDays: 45 }, "unknown", "unknown", "unknown"];
    await setChecks(db, ctx.ws, a, spec);
    expect((await fitOf(db, a)).met).toBe(7);
    expect(await retierAccount(db, ctx.ws, a)).toBe("B");
    expect((await db.query<{ tier: string }>("select tier from accounts where id = $1", [a])).rows[0].tier).toBe("B");
  });

  it("in the database: the same account with a 12-day-old trigger is tier A", async () => {
    // @spec: prompts/BP-05a-research-engine.md "Given N ≥ 7, gates pass and a trigger 12 days old Then tier A; Given the same with a"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = await account(db, ctx);
    await setChecks(db, ctx.ws, a, ["met", "met", "met", "met", "met", "met", { state: "met", ageDays: 12 }, "unknown", "unknown", "unknown"]);
    expect(await retierAccount(db, ctx.ws, a)).toBe("A");
  });

  it("in the database: a pre-seed account with 8 met but required criterion 4 unknown is not A or B", async () => {
    // @spec: prompts/BP-05a-research-engine.md "Given a pre-seed account missing a required criterion When tiered Then it is never tier A"
    db = await openMemoryDb();
    const ctx = await withStage(db, "pre_seed");
    const a = await account(db, ctx);
    await setChecks(db, ctx.ws, a, ["met", "met", "met", "unknown", "met", "met", "met", "met", { state: "met", ageDays: 3 }, "unknown"]);
    const fit = await fitOf(db, a);
    expect(fit.met).toBe(8);
    expect(fit.requiredMet).toBeLessThan(fit.requiredTotal);
    expect(["A", "B"]).not.toContain(await retierAccount(db, ctx.ws, a));
  });
});

describe("BP-05a founder override (CRIT.override)", () => {
  it("sets the state with a note, records who, and writes an audit row", async () => {
    // @spec: prompts/BP-05a-research-engine.md "criterion_checks override fields; audit row"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = await account(db, ctx);
    await setChecks(db, ctx.ws, a, Array(10).fill("unknown"));
    const audit0 = await count(db, "select 1 from audit_log");
    const r = await overrideCriterion(db, ctx, { accountId: a, position: 3, state: "not_met", note: "They moved off that stack last month.", idempotencyId: idem("ovr") });
    expect(r.ok).toBe(true);
    const row = await db.query<{ state: string; note: string }>(
      "select k.state, k.override_note as note from criterion_checks k join icp_criteria c on c.id = k.criterion_id where k.account_id = $1 and c.position = 3",
      [a],
    );
    expect(row.rows[0]).toEqual({ state: "not_met", note: "They moved off that stack last month." });
    expect(await count(db, "select 1 from audit_log")).toBeGreaterThan(audit0);
  });

  it("an empty note is refused and nothing changes", async () => {
    // @spec: prompts/BP-05a-research-engine.md "Empty note refused"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = await account(db, ctx);
    await setChecks(db, ctx.ws, a, Array(10).fill("unknown"));
    const cc = await db.changeCounter();
    const r = await overrideCriterion(db, ctx, { accountId: a, position: 3, state: "met", note: "   ", idempotencyId: idem("ovr") });
    expect(r).toMatchObject({ ok: false, code: "invalid" });
    expect(await db.changeCounter()).toBe(cc);
  });
});

describe("BP-05a Account state machine (DATA_MODEL §4, D169)", () => {
  it("an unlisted transition is rejected by the database (universe -> approved)", async () => {
    // @spec: docs/spec/DATA_MODEL.md "A trigger rejects any transition not listed"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = await account(db, ctx);
    expect((await db.query<{ s: string }>("select status as s from accounts where id = $1", [a])).rows[0].s).toBe("universe");
    await expect(db.raw.query("update accounts set status = 'approved' where id = $1", [a])).rejects.toThrow();
  });

  it("universe -> watch needs N ≥ 5; a valid move writes a history row", async () => {
    // @spec: docs/spec/DATA_MODEL.md "universe → watch | gates pass, N ≥ 5"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = await account(db, ctx);
    await setChecks(db, ctx.ws, a, ["met", "met", "met", "met", "unknown", "unknown", "unknown", "unknown", "unknown", "unknown"]);
    await expect(db.raw.query("update accounts set status = 'watch' where id = $1", [a])).rejects.toThrow();
    const b = await account(db, ctx, "beta.example");
    await setChecks(db, ctx.ws, b, ["met", "met", "met", "met", "met", "unknown", "unknown", "unknown", "unknown", "unknown"], "beta.example");
    await db.raw.query("update accounts set status = 'watch' where id = $1", [b]);
    expect(await count(db, "select 1 from account_status_history where account_id = $1 and \"from\" = 'universe' and \"to\" = 'watch'", [b])).toBe(1);
  });

  it("watch -> queued needs N ≥ 7 and the required criteria", async () => {
    // @spec: docs/spec/DATA_MODEL.md "watch → queued | N ≥ 7, required criteria met, step 0 done"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed"); // required #1, #6
    await completeStep0(db, ctx, "seed");
    const a = await account(db, ctx);
    await setChecks(db, ctx.ws, a, ["met", "met", "met", "met", "met", "unknown", "met", "met", "unknown", "unknown"]);
    await db.raw.query("update accounts set status = 'watch' where id = $1", [a]);
    await expect(db.raw.query("update accounts set status = 'queued' where id = $1", [a])).rejects.toThrow(); // #6 missing
  });

  it("queued -> awaiting_owner is rejected until BP-06 builds its guard (sourced Why them + Why now, verified emails)", async () => {
    // @spec: docs/spec/DATA_MODEL.md "A transition whose guard reads a table not built yet is rejected"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    await completeStep0(db, ctx, "seed");
    const a = await account(db, ctx);
    await setChecks(db, ctx.ws, a, ALL_MET);
    await db.raw.query("update accounts set status = 'watch' where id = $1", [a]);
    await db.raw.query("update accounts set status = 'queued' where id = $1", [a]);
    await expect(db.raw.query("update accounts set status = 'awaiting_owner' where id = $1", [a])).rejects.toThrow();
  });

  it("any pre-send status -> parked when a disqualifier is found", async () => {
    // @spec: docs/spec/DATA_MODEL.md "any pre-send → parked | disqualifier found"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = await account(db, ctx);
    await expect(db.raw.query("update accounts set status = 'parked' where id = $1", [a])).rejects.toThrow(); // no disqualifier yet
    await db.raw.query("update accounts set disqualifier = 'Already a customer' where id = $1", [a]);
    await db.raw.query("update accounts set status = 'parked' where id = $1", [a]);
    expect(await count(db, "select 1 from account_status_history where account_id = $1 and \"to\" = 'parked'", [a])).toBe(1);
  });
});
