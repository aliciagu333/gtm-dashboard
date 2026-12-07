// BP-05a tests-first (tests-ahead draft): step 0 for each stage (F-S2-18), the batch block
// without step 0, and step 0 as a setup step in the BP-04a registry (CT-1 setup-steps).
//
// Module API these tests fix:
//   @/lib/research/step0   saveHypothesis(db, ctx, { customerType, problem, evidence, keepKillRule, idempotencyId })
//                          addStep0Customer(db, ctx, { kind: "best"|"lost"|"won", nameOrDomain, idempotencyId })
//                          confirmPattern(db, ctx, { facts: { text, confirmed }[], idempotencyId })
//                          isStep0Done(db, ws) -> boolean; registerStep0(registry, db): id "step0", order 40
//   @/lib/research/batch   requestBatch(db, ctx, { accountIds, idempotencyId }) -> refused "Finish step 0 first"
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { completeStep0, count, idem, withStage } from "../support/research-engine";
import { createFakeSetupRegistry } from "../support/contracts/setup-steps";
import { saveHypothesis, addStep0Customer, confirmPattern, isStep0Done, registerStep0 } from "@/lib/research/step0";
import { requestBatch } from "@/lib/research/batch";
import { upsertAccount } from "@/lib/research/accounts";
import { readActiveConfig } from "@/lib/stage/config";
import { switchStage } from "@/lib/stage/actions";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const STAGES = ["pre_seed", "seed", "series_a_plus"] as const;

describe("BP-05a no research batch without step 0 (acceptance 1, F-S2-18)", () => {
  for (const stage of STAGES) {
    it(`${stage}: a batch before step 0 is refused with "Finish step 0 first" and queues nothing`, async () => {
      // @spec: prompts/BP-05a-research-engine.md acceptance 1
      db = await openMemoryDb();
      const ctx = await withStage(db, stage);
      const a = await upsertAccount(db, ctx, { domain: "acme.example", name: "Acme", idempotencyId: idem("a") });
      const jobs0 = await count(db, "select 1 from jobs");
      const r = await requestBatch(db, ctx, { accountIds: [a.ok && a.data ? a.data.accountId : ""], idempotencyId: idem("batch") });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toBe("Finish step 0 first");
      expect(await count(db, "select 1 from jobs")).toBe(jobs0);
    });

    it(`${stage}: after step 0 the same batch is accepted and queued`, async () => {
      // @spec: prompts/BP-05a-research-engine.md acceptance 1 (the converse); AGENTS §5 step 1 "No batch runs before step 0"
      db = await openMemoryDb();
      const ctx = await withStage(db, stage);
      await completeStep0(db, ctx, stage);
      expect(await isStep0Done(db, ctx.ws)).toBe(true);
      const a = await upsertAccount(db, ctx, { domain: "acme.example", name: "Acme", idempotencyId: idem("a") });
      const r = await requestBatch(db, ctx, { accountIds: [a.ok && a.data ? a.data.accountId : ""], idempotencyId: idem("batch") });
      expect(r.ok).toBe(true);
      expect(await count(db, "select 1 from jobs where kind = 'research'")).toBe(1);
    });
  }

  it("step 0 is per stage: after a switch the new stage's step 0 is missing again and batches are refused", async () => {
    // @spec: prompts/BP-05a-research-engine.md "A trigger blocks any research batch without step 0 for the current stage"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    await completeStep0(db, ctx, "seed");
    expect((await switchStage(db, ctx, { to: "series_a_plus", idempotencyId: idem("sw") })).ok).toBe(true);
    expect(await isStep0Done(db, ctx.ws)).toBe(false);
    const r = await requestBatch(db, ctx, { accountIds: [], idempotencyId: idem("batch") });
    expect(r).toMatchObject({ ok: false, message: "Finish step 0 first" });
  });

  it("the database itself refuses a research job for a stage without step 0 (not only the action)", async () => {
    // @spec: docs/spec/DATA_MODEL.md §3b step0_inputs "T: no research batch without step 0 for the current stage"
    db = await openMemoryDb();
    const ctx = await withStage(db, "pre_seed");
    await expect(
      db.raw.query(
        "insert into jobs (workspace_id, kind, payload, run_after, idempotency_key, status, attempts, max_attempts) values ($1, 'research', '{}'::jsonb, now(), $2, 'queued', 0, 1)",
        [ctx.ws, idem("job")],
      ),
    ).rejects.toThrow();
  });
});

describe("BP-05a step 0 per stage (SCREENS_SPEC §2 step 4)", () => {
  it("pre-seed: the hypothesis saves a step0_inputs row and a segment with its keep/kill rule, with an audit row", async () => {
    // @spec: prompts/BP-05a-research-engine.md STEP0.preseed.save "step0_inputs row; segment row with keep/kill rule; audit row"
    db = await openMemoryDb();
    const ctx = await withStage(db, "pre_seed");
    const audit0 = await count(db, "select 1 from audit_log");
    const r = await saveHypothesis(db, ctx, {
      customerType: "small accounting firms",
      problem: "month-end reconciliation takes days",
      evidence: "job posts asking for reconciliation analysts",
      keepKillRule: "Keep it if 2 of the first 80 accounts agree to a call; rethink it if none do.",
      idempotencyId: idem("hyp"),
    });
    expect(r.ok).toBe(true);
    expect(await count(db, "select 1 from step0_inputs where stage = 'pre_seed' and completed_at is not null")).toBe(1);
    const seg = await db.query<{ k: string; h: string }>("select keep_kill_rule as k, hypothesis as h from segments");
    expect(seg.rows).toHaveLength(1);
    expect(seg.rows[0].k).toMatch(/2 of the first 80/);
    expect(seg.rows[0].h).toMatch(/small accounting firms/);
    expect(await count(db, "select 1 from audit_log")).toBeGreaterThan(audit0);
  });

  it("pre-seed: a missing keep/kill rule is a field message; nothing is saved", async () => {
    // @spec: prompts/BP-05a-research-engine.md STEP0.preseed.save "Missing keep/kill rule: field message"
    db = await openMemoryDb();
    const ctx = await withStage(db, "pre_seed");
    const r = await saveHypothesis(db, ctx, { customerType: "firms", problem: "p", evidence: "e", keepKillRule: " ", idempotencyId: idem("hyp") });
    expect(r).toMatchObject({ ok: false, code: "invalid" });
    if (!r.ok) expect(r.message).toMatch(/keep|kill|rule/i);
    expect(await count(db, "select 1 from step0_inputs")).toBe(0);
    expect(await count(db, "select 1 from segments")).toBe(0);
  });

  it("seed: 3 best and 3 lost are founder-input rows; a duplicate domain is 'Already added'", async () => {
    // @spec: prompts/BP-05a-research-engine.md STEP0.seed.add "Founder-input rows | Duplicate domain: 'Already added'"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    for (const [kind, d] of [["best", "a"], ["best", "b"], ["best", "c"], ["lost", "x"], ["lost", "y"], ["lost", "z"]] as const) {
      expect((await addStep0Customer(db, ctx, { kind, nameOrDomain: `${d}.example`, idempotencyId: idem("s0") })).ok).toBe(true);
    }
    const dup = await addStep0Customer(db, ctx, { kind: "best", nameOrDomain: "HTTPS://WWW.A.example/", idempotencyId: idem("s0") });
    expect(dup).toMatchObject({ ok: false, message: "Already added" });
    expect(await isStep0Done(db, ctx.ws)).toBe(false); // the shared facts are not confirmed yet
  });

  it("seed: fewer than 3 best customers is not enough for step 0", async () => {
    // @spec: docs/design/SCREENS_SPEC.md §2 step 4 "mark your 3–5 best customers and 3 lost ones"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    await addStep0Customer(db, ctx, { kind: "best", nameOrDomain: "a.example", idempotencyId: idem("s0") });
    await addStep0Customer(db, ctx, { kind: "best", nameOrDomain: "b.example", idempotencyId: idem("s0") });
    for (const d of ["x", "y", "z"]) await addStep0Customer(db, ctx, { kind: "lost", nameOrDomain: `${d}.example`, idempotencyId: idem("s0") });
    const r = await confirmPattern(db, ctx, { facts: [{ text: "Uses a help center", confirmed: true }], idempotencyId: idem("pat") });
    expect(r.ok).toBe(false);
    expect(await isStep0Done(db, ctx.ws)).toBe(false);
  });

  it("seed: confirming the shared facts completes step 0 and bumps the config version; 'Not true' removes a fact", async () => {
    // @spec: prompts/BP-05a-research-engine.md STEP0.pattern.confirm "Confirmed facts saved; config version bumped | 'Not true' removes the fact"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    for (const [kind, d] of [["best", "a"], ["best", "b"], ["best", "c"], ["lost", "x"], ["lost", "y"], ["lost", "z"]] as const) {
      await addStep0Customer(db, ctx, { kind, nameOrDomain: `${d}.example`, idempotencyId: idem("s0") });
    }
    const v0 = (await readActiveConfig(db, ctx.ws))?.version ?? 0;
    const r = await confirmPattern(db, ctx, {
      facts: [
        { text: "Uses a self-serve help center", confirmed: true },
        { text: "Has 50–200 employees", confirmed: false },
      ],
      idempotencyId: idem("pat"),
    });
    expect(r.ok).toBe(true);
    expect(await isStep0Done(db, ctx.ws)).toBe(true);
    expect((await readActiveConfig(db, ctx.ws))?.version).toBe(v0 + 1);
    const payload = await db.query<{ p: string }>("select payload::text as p from step0_inputs where stage = 'seed'");
    expect(payload.rows[0].p).toMatch(/self-serve help center/);
    expect(payload.rows[0].p).not.toMatch(/50–200 employees/);
  });

  it("Series A+: fewer than 3 closed-won deals cannot complete step 0", async () => {
    // @spec: docs/design/STAGE_PLAYBOOKS.md §2 Step 0 "Agent extracts closed-won pattern from ≥3 wins"; SCREENS_SPEC §2 step 4 "(at least 3)"
    db = await openMemoryDb();
    const ctx = await withStage(db, "series_a_plus");
    await addStep0Customer(db, ctx, { kind: "won", nameOrDomain: "w1.example", idempotencyId: idem("s0") });
    await addStep0Customer(db, ctx, { kind: "won", nameOrDomain: "w2.example", idempotencyId: idem("s0") });
    expect((await confirmPattern(db, ctx, { facts: [{ text: "x", confirmed: true }], idempotencyId: idem("pat") })).ok).toBe(false);
    await addStep0Customer(db, ctx, { kind: "won", nameOrDomain: "w3.example", idempotencyId: idem("s0") });
    expect((await confirmPattern(db, ctx, { facts: [{ text: "Raised a Series A in the last year", confirmed: true }], idempotencyId: idem("pat") })).ok).toBe(true);
    expect(await isStep0Done(db, ctx.ws)).toBe(true);
  });

  it("step 0 registers in the wizard between the sales-cycle question (35) and step 5 (50)", async () => {
    // @spec: prompts/BP-05a-research-engine.md "Step 0 (F-S2-18) as a setup step registered in the BP-04a wizard"
    db = await openMemoryDb();
    const ctx = await withStage(db, "pre_seed");
    const registry = createFakeSetupRegistry();
    registerStep0(registry, db);
    const s = registry.steps().find((x) => x.id === "step0");
    expect(s).toMatchObject({ id: "step0", order: 40, home: "BP-05a" });
    expect(await s!.isDone({ ws: ctx.ws })).toBe(false);
    await completeStep0(db, ctx, "pre_seed");
    expect(await s!.isDone({ ws: ctx.ws })).toBe(true);
  });
});
