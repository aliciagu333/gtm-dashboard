// BP-04b tests-first (tests-ahead draft): Settings -> Basics -> Stage switch with a "what will
// change" preview, versioning and history; default editors; locked items (F-S1-05).
//
// Module API these tests fix:
//   @/lib/stage/actions  previewSwitch(db, ws, to) -> { changes: { area, from, to }[] } (read-only)
//                        switchStage(db, ctx, { to, idempotencyId })
//                        saveDefaults(db, ctx, { edit, idempotencyId }) where edit is one of
//                          { kind: "criterion", position, label?, required?, freshnessDays? }
//                          { kind: "rule", key, value }
//                          { kind: "sequence", steps: { day, channel, optional? }[] }
//                        undoDefaults(db, ctx, { idempotencyId }) restores the previous version
//   @/lib/stage/seed     LOCKED, LOCKED_KEYS (rule keys that are locked: shown fixed, never saved)
//   @/lib/stage/config   readActiveConfig(db, ws)
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db, allowResearchJobs } from "../support/db";
import { auditRows, changeCounter, count, idem, ownerCtx } from "../support/stage";
import { pickTraction, previewSwitch, switchStage, saveDefaults, undoDefaults } from "@/lib/stage/actions";
import { readActiveConfig } from "@/lib/stage/config";
import { LOCKED_KEYS } from "@/lib/stage/seed";
import { enqueue, getJob } from "@/lib/jobs/queue";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

async function onSeed(): Promise<{ db: Db; ws: string; ctx: Awaited<ReturnType<typeof ownerCtx>> }> {
  const d = await openMemoryDb();
  const ctx = await ownerCtx(d);
  const r = await pickTraction(d, ctx, { traction: "customers_1_30", idempotencyId: idem("stage") });
  expect(r.ok).toBe(true);
  return { db: d, ws: ctx.ws, ctx };
}

describe("BP-04b stage switch (acceptance 2, F-S1-05)", () => {
  it("seed -> Series A+: preview lists what changes, then a new config version, history keeps both, old records keep their config_version", async () => {
    // ref: prompts/BP-04b-stage-pace-defaults.md acceptance 2
    // @spec: prompts/BP-04b-stage-pace-defaults.md
    const s = await onSeed();
    db = s.db;
    const seedCfg = await readActiveConfig(db, s.ws);
    const seedRow = await db.query("select * from agent_configs where workspace_id = $1 and stage = 'seed'", [s.ws]);
    const seedCriteria = await db.query(
      "select c.position, c.label, c.required, c.freshness_days from icp_criteria c join icp_rubrics r on r.id = c.rubric_id where r.workspace_id = $1 and r.stage = 'seed' order by c.position",
      [s.ws],
    );

    // The preview is read-only and names what will change.
    const cc0 = await changeCounter(db);
    const preview = await previewSwitch(db, s.ws, "series_a_plus");
    expect(await changeCounter(db)).toBe(cc0);
    const areas = preview.changes.map((c) => c.area);
    for (const area of ["criteria", "required", "sequence", "decision_rules"]) expect(areas).toContain(area);
    for (const c of preview.changes) expect(c.from).not.toEqual(c.to);

    const audit0 = await auditRows(db);
    const res = await switchStage(db, s.ctx, { to: "series_a_plus", idempotencyId: idem("switch") });
    expect(res.ok).toBe(true);
    expect(await auditRows(db)).toBeGreaterThan(audit0);

    const cfg = await readActiveConfig(db, s.ws);
    expect(cfg?.stage).toBe("series_a_plus");
    expect(cfg?.criteria.filter((c) => c.required).map((c) => c.position)).toEqual([1, 9]);
    expect(await count(db, "select 1 from agent_configs where workspace_id = $1", [s.ws])).toBe(2);

    // History keeps both stages; exactly one open row.
    const hist = await db.query<{ stage: string; ended_at: unknown }>(
      "select stage, ended_at from workspace_stage_history where workspace_id = $1 order by started_at, stage",
      [s.ws],
    );
    expect(hist.rows.map((r) => r.stage).sort()).toEqual(["seed", "series_a_plus"]);
    expect(hist.rows.filter((r) => r.ended_at === null).map((r) => r.stage)).toEqual(["series_a_plus"]);

    // Existing records keep their config_version: the seed config and rubric are untouched.
    expect((await db.query("select * from agent_configs where workspace_id = $1 and stage = 'seed'", [s.ws])).rows).toEqual(seedRow.rows);
    expect(
      (
        await db.query(
          "select c.position, c.label, c.required, c.freshness_days from icp_criteria c join icp_rubrics r on r.id = c.rubric_id where r.workspace_id = $1 and r.stage = 'seed' order by c.position",
          [s.ws],
        )
      ).rows,
    ).toEqual(seedCriteria.rows);
    expect(seedCfg?.version).toBe(1);
  });

  it("switching back to seed opens a new history row and a new config version; nothing is overwritten", async () => {
    // ref: docs/spec/AGENTS.md §6 "On a switch ... A new config version is created"; STAGE_PLAYBOOKS §0 "history is kept on switch"
    // @spec: docs/spec/AGENTS.md "A new config version is created"
    const s = await onSeed();
    db = s.db;
    expect((await switchStage(db, s.ctx, { to: "series_a_plus", idempotencyId: idem("switch") })).ok).toBe(true);
    expect((await switchStage(db, s.ctx, { to: "seed", idempotencyId: idem("switch") })).ok).toBe(true);
    expect(await count(db, "select 1 from workspace_stage_history where workspace_id = $1", [s.ws])).toBe(3);
    const versions = await db.query<{ version: number }>(
      "select version from agent_configs where workspace_id = $1 and stage = 'seed' order by version",
      [s.ws],
    );
    expect(versions.rows.map((r) => Number(r.version))).toEqual([1, 2]);
    expect((await readActiveConfig(db, s.ws))?.version).toBe(2);
  });

  it("a switch to the current stage, or a replayed switch, changes nothing", async () => {
    // ref: docs/spec/BUG_PREVENTION.md UI-91 (double submit); prompts/BP-04b SETTINGS.stage.switch
    // @spec: docs/spec/BUG_PREVENTION.md "UI-91"
    const s = await onSeed();
    db = s.db;
    const id = idem("switch");
    expect((await switchStage(db, s.ctx, { to: "series_a_plus", idempotencyId: id })).ok).toBe(true);
    await switchStage(db, s.ctx, { to: "series_a_plus", idempotencyId: id });
    const same = await switchStage(db, s.ctx, { to: "series_a_plus", idempotencyId: idem("switch") });
    expect(same.ok).toBe(true);
    expect(await count(db, "select 1 from workspace_stage_history where workspace_id = $1", [s.ws])).toBe(2);
    expect(await count(db, "select 1 from agent_configs where workspace_id = $1", [s.ws])).toBe(2);
  });

  it("a switch while a job is running neither fails nor cancels the job (approved work keeps running, D104)", async () => {
    // ref: prompts/BP-04b-stage-pace-defaults.md "a switch while a job is running (BP-03a job runner)"; D104
    // @spec: prompts/BP-04b-stage-pace-defaults.md "D104"
    const s = await onSeed();
    db = s.db;
    await allowResearchJobs(db, s.ws); // D360: research jobs need step 0
    const { jobId } = await enqueue(db, { ws: s.ws, kind: "research", payload: { configVersion: 1 }, runAfterMs: 1_765_000_000_000, maxAttempts: 1 });
    const before = await getJob(db, jobId);
    expect((await switchStage(db, s.ctx, { to: "pre_seed", idempotencyId: idem("switch") })).ok).toBe(true);
    const after = await getJob(db, jobId);
    expect(after.status).toBe(before.status);
    expect(after.payload).toEqual(before.payload);
  });

  it("a switch needs the Owner: any other role is refused and nothing changes", async () => {
    // ref: prompts/BP-04b critical "every control here is the Owner's" (v1, D118)
    // @spec: prompts/BP-04b-stage-pace-defaults.md "every control here is the Owner's"
    const s = await onSeed();
    db = s.db;
    for (const role of ["admin", "member", "viewer"] as const) {
      const r = await switchStage(db, { ...s.ctx, role }, { to: "pre_seed", idempotencyId: idem("switch") });
      expect(r).toMatchObject({ ok: false, code: "forbidden" });
    }
    expect((await readActiveConfig(db, s.ws))?.stage).toBe("seed");
  });
});

describe("BP-04b default editors (acceptance 3, F-S1-05)", () => {
  const edits = [
    { name: "criterion wording", edit: { kind: "criterion", position: 2, label: "Size within our best customers' headcount band" } },
    { name: "required flag", edit: { kind: "criterion", position: 3, required: true } },
    { name: "freshness window", edit: { kind: "criterion", position: 6, freshnessDays: 180 } },
    { name: "decision rule", edit: { kind: "rule", key: "min_held_to_qualified_pct", value: 35 } },
    {
      name: "sequence template",
      edit: { kind: "sequence", steps: [{ day: 0, channel: "email" }, { day: 3, channel: "email" }, { day: 7, channel: "linkedin_message" }] },
    },
  ] as const;

  for (const e of edits) {
    it(`saving a ${e.name} creates a new config version and an audit row`, async () => {
      // ref: prompts/BP-04b-stage-pace-defaults.md acceptance 3 "a new config version is saved"
      // @spec: prompts/BP-04b-stage-pace-defaults.md "a new config version is saved"
      const s = await onSeed();
      db = s.db;
      const audit0 = await auditRows(db);
      const r = await saveDefaults(db, s.ctx, { edit: e.edit as never, idempotencyId: idem("edit") });
      expect(r.ok).toBe(true);
      expect(await auditRows(db)).toBeGreaterThan(audit0);
      const cfg = await readActiveConfig(db, s.ws);
      expect(cfg?.stage).toBe("seed");
      expect(cfg?.version).toBe(2);
      expect(await count(db, "select 1 from agent_configs where workspace_id = $1 and stage = 'seed'", [s.ws])).toBe(2);
      if (e.edit.kind === "criterion" && "label" in e.edit) expect(cfg?.criteria[1].label).toBe(e.edit.label);
      if (e.edit.kind === "criterion" && "required" in e.edit) expect(cfg?.criteria[2].required).toBe(true);
      if (e.edit.kind === "criterion" && "freshnessDays" in e.edit) expect(cfg?.criteria[5].freshnessDays).toBe(180);
      if (e.edit.kind === "rule") expect(cfg?.decisionRules[e.edit.key]?.value).toBe(35);
      if (e.edit.kind === "sequence") expect(cfg?.sequenceTemplate.steps.map((x) => x.day)).toEqual([0, 3, 7]);
    });
  }

  it("the previous version keeps its values (records made under v1 still read v1), and Undo restores them as a new version", async () => {
    // ref: prompts/BP-04b SETTINGS.defaults.save "Saved state; Undo available"; AGENTS §6 "Founder edits create a new version"
    // @spec: prompts/BP-04b-stage-pace-defaults.md "Saved state; Undo available"
    const s = await onSeed();
    db = s.db;
    await saveDefaults(db, s.ctx, { edit: { kind: "criterion", position: 6, freshnessDays: 30 }, idempotencyId: idem("edit") });
    const v1 = await db.query<{ freshness_days: number }>(
      "select c.freshness_days from icp_criteria c join icp_rubrics r on r.id = c.rubric_id join agent_configs a on a.rubric_id = r.id where a.workspace_id = $1 and a.version = 1 and c.position = 6",
      [s.ws],
    );
    expect(Number(v1.rows[0].freshness_days)).toBe(365);
    expect((await undoDefaults(db, s.ctx, { idempotencyId: idem("undo") })).ok).toBe(true);
    const cfg = await readActiveConfig(db, s.ws);
    expect(cfg?.version).toBe(3);
    expect(cfg?.criteria[5].freshnessDays).toBe(365);
  });

  it("a locked rule is fixed: saving it is refused with a plain reason and creates no version", async () => {
    // ref: prompts/BP-04b-stage-pace-defaults.md acceptance 3 "Given a locked rule Then it shows as fixed and cannot be changed"
    // @spec: prompts/BP-04b-stage-pace-defaults.md "Given a locked rule Then it shows as fixed and cannot be changed"
    const s = await onSeed();
    db = s.db;
    expect(LOCKED_KEYS.length).toBeGreaterThan(0);
    for (const key of LOCKED_KEYS) {
      const r = await saveDefaults(db, s.ctx, { edit: { kind: "rule", key, value: 999 }, idempotencyId: idem("edit") });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toMatch(/fixed|locked|can't be changed|cannot be changed/i);
    }
    expect((await readActiveConfig(db, s.ws))?.version).toBe(1);
  });

  const invalid = [
    { name: "a window of 0 days", edit: { kind: "criterion", position: 6, freshnessDays: 0 } },
    { name: "position 11", edit: { kind: "criterion", position: 11, label: "Eleventh" } },
    { name: "an empty label", edit: { kind: "criterion", position: 2, label: "   " } },
    { name: "a negative threshold", edit: { kind: "rule", key: "min_held_to_qualified_pct", value: -5 } },
    { name: "a percentage over 100", edit: { kind: "rule", key: "min_held_to_qualified_pct", value: 140 } },
    { name: "an empty sequence", edit: { kind: "sequence", steps: [] } },
    { name: "a slip threshold (edited in BP-27, not here)", edit: { kind: "rule", key: "slip_no_meeting_days", value: 9 } },
  ] as const;
  for (const e of invalid) {
    it(`${e.name} is refused with a field message and saves nothing`, async () => {
      // ref: prompts/BP-04b SETTINGS.defaults.save "invalid value: field message"; D168 (3) slip thresholds are not in this editor
      // @spec: prompts/BP-04b-stage-pace-defaults.md "invalid value: field message"
      const s = await onSeed();
      db = s.db;
      const cc = await changeCounter(db);
      const r = await saveDefaults(db, s.ctx, { edit: e.edit as never, idempotencyId: idem("edit") });
      expect(r).toMatchObject({ ok: false, code: "invalid" });
      if (!r.ok) expect(r.message.trim().length).toBeGreaterThan(0);
      expect(await changeCounter(db)).toBe(cc);
      expect((await readActiveConfig(db, s.ws))?.version).toBe(1);
    });
  }
});
