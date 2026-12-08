// BP-07 interaction-contract rows (BR-2), driven through the one action wrapper and asserted on
// the database: DRAFT.ack, DRAFT.anyway, DRAFT.option, DRAFT.regenerate, DRAFT.why, plus SEC-09
// (strict action input) and UI-56/UI-17 (autosaved edits survive a reload).
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, reopen, snapshot, type Db } from "../support/db";
import { seedAccount, seedLegalIdentity, ownerCtx, scriptedAgents, writerOutput, reviewerVerdict, T0 } from "../support/drafting";
import { ackUnverified, draftAnyway, chooseOption, regenerate, saveDraftEdit, whyThisWording, getDraft } from "@/lib/drafts/actions";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

async function draftedStep(d: Db) {
  const s = await seedAccount(d);
  await seedLegalIdentity(d, s.ws);
  const a = scriptedAgents({ writer: [writerOutput()], reviewer: [reviewerVerdict()] });
  const r = await regenerate(d, ownerCtx(s.ws), { accountId: s.accountId, call: a.call, nowMs: T0 });
  expect(r.ok).toBe(true);
  const step = (await d.query<{ id: string }>("select id from sequence_steps where step_no = 1 limit 1")).rows[0].id;
  return { ...s, stepId: step, calls: a.calls };
}

describe("BP-07 contract rows (BR-2)", () => {
  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "Kept unverified by {name}")
  it("DRAFT.ack: 'Keep as is' sets unverified_ack_by and writes an audit row", async () => {
    db = await openMemoryDb();
    const { ws, stepId } = await draftedStep(db);
    const r = await ackUnverified(db, ownerCtx(ws), { stepId, sentence: 0 });
    expect(r.ok).toBe(true);
    const mb = await db.query<{ unverified_ack_by: unknown }>("select unverified_ack_by from message_bodies where step_id = $1 order by created_at desc limit 1", [stepId]);
    expect(mb.rows[0].unverified_ack_by).not.toBeNull();
    const audit = await db.query("select * from audit_log where action = 'draft.unverified_ack'");
    expect(audit.rows).toHaveLength(1);
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "Still blocked from review without sourced Why rows")
  it("DRAFT.anyway: a None-evidence account gets a 'Low evidence' draft and a run row; review stays blocked without sourced Why rows", async () => {
    db = await openMemoryDb();
    const s = await seedAccount(db);
    await seedLegalIdentity(db, s.ws);
    const a = scriptedAgents({ writer: [writerOutput()], reviewer: [reviewerVerdict()] });
    const runsBefore = (await db.query("select * from agent_runs")).rows.length;
    const r = await draftAnyway(db, ownerCtx(s.ws), { accountId: s.accountId, call: a.call, nowMs: T0 });
    expect(r.ok).toBe(true);
    const seq = await db.query<{ label: string | null }>("select label from sequences where account_id = $1", [s.accountId]);
    expect(seq.rows[0].label).toBe("Low evidence");
    expect((await db.query("select * from agent_runs")).rows.length).toBeGreaterThan(runsBefore);
    await expect(db.query("update accounts set status = 'awaiting_owner' where id = $1", [s.accountId])).rejects.toThrow();
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "Choose one of 2 low-evidence options")
  it("DRAFT.option: picking one of the 2 low-evidence options keeps it", async () => {
    db = await openMemoryDb();
    const { ws, stepId } = await draftedStep(db);
    const r = await chooseOption(db, ownerCtx(ws), { stepId, option: 2 });
    expect(r.ok).toBe(true);
    expect((await getDraft(db, stepId))!.chosenOption).toBe(2);
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "Over the cost cap: refused with the reason")
  it("DRAFT.regenerate: a new body version, status 'Needs review', a run row; over the cost cap it is refused with the reason", async () => {
    db = await openMemoryDb();
    const { ws, accountId, stepId } = await draftedStep(db);
    const v1 = (await getDraft(db, stepId))!.version;
    const r = await regenerate(db, ownerCtx(ws), { accountId, call: scriptedAgents({ writer: [writerOutput()], reviewer: [reviewerVerdict()] }).call, nowMs: T0 });
    expect(r.ok).toBe(true);
    const after = (await getDraft(db, (await db.query<{ id: string }>("select id from sequence_steps where step_no = 1 limit 1")).rows[0].id))!;
    expect(after.version).toBeGreaterThan(v1);
    expect(after.statusWords).toBe("Needs review");
    const capped = await regenerate(db, ownerCtx(ws), { accountId, call: scriptedAgents({ writer: [writerOutput()] }).call, nowMs: T0, costCapUsd: 0 });
    expect(capped.ok).toBe(false);
    if (!capped.ok) expect(capped.message).toMatch(/cap/i);
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "Given a draft When its \"Why\" is opened Then it links to the agent run that wrote it")
  it("DRAFT.why: one line naming the fact and the skeleton, linked to the run that wrote it", async () => {
    db = await openMemoryDb();
    const { stepId } = await draftedStep(db);
    const w = await whyThisWording(db, stepId);
    expect(w.line).toMatch(/skeleton/i);
    expect(w.runId).toBeTruthy();
    const run = await db.query("select * from agent_runs where id = $1", [w.runId]);
    expect(run.rows).toHaveLength(1);
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "every control here is the Owner's")
  it("only the Owner may act (v1 one founder, D118); other roles are refused", async () => {
    db = await openMemoryDb();
    const { ws, stepId } = await draftedStep(db);
    const r = await ackUnverified(db, { role: "viewer", ws, actorId: null }, { stepId, sentence: 0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("forbidden");
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "actions accept only the fields they need (no role, workspace or approval flags from the client)")
  it("SEC-09: extra role / workspace_id / approved fields are a typed validation error and change nothing", async () => {
    db = await openMemoryDb();
    const { ws, stepId } = await draftedStep(db);
    const before = await getDraft(db, stepId);
    const r = await saveDraftEdit(db, ownerCtx(ws), { stepId, body: "edited", role: "owner", workspace_id: "other", approved: true } as never);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("invalid");
    expect(await getDraft(db, stepId)).toEqual(before);
  });

  // @spec: prompts/BP-07-writer-voice-reviewer.md
  // (traces to: prompts/BP-07-writer-voice-reviewer.md "Given a founder editing a draft When the page refreshes Then the edit is still there")
  it("UI-56/UI-17: an autosaved edit, even one over the limit, survives a reload", async () => {
    db = await openMemoryDb();
    const { ws, stepId } = await draftedStep(db);
    const long = "word ".repeat(120).trim();
    const r = await saveDraftEdit(db, ownerCtx(ws), { stepId, body: long });
    expect(r.ok).toBe(true); // saved as an edit; the limit only blocks `ready`
    const dump = await snapshot(db);
    await db.close();
    db = await reopen(dump);
    const d = await getDraft(db, stepId);
    expect(d!.body).toContain(long);
    expect(d!.problems.map((p: { code: string }) => p.code)).toContain("too_long");
  });
});
