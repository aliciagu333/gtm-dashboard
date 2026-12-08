// BP-18 acceptance (Tier 2, written with the code): the proof library on BP-06's proof_items and
// its single permission function (F-S6-15, CC-09). needsProvider BP-06 (proof_items, proof-policy)
// and BP-07 (sequence steps, for voided drafts): runs on main once they are passing (D202).
import { describe, expect, it, afterEach, beforeEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, approverCtx } from "../support/pipeline";
import { wsOf, count } from "../support/booking-seed";
import { saveProof, setProofPermission, listProof, draftLine, PROOF_MESSAGES } from "@/lib/proof/library";
import { registerRealProviders } from "@/lib/contracts/providers-real";

let db: Db | null = null;
// BP-06 registers its real permission function here (the one copy, CC-09).
beforeEach(() => registerRealProviders());
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("proof library (F-S6-15)", () => {
  // @spec: prompts/BP-18-pipeline-proof.md "PROOF.save (missing permission refused)"
  it("a missing permission is refused; a saved item is listed with its permission", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const bad = await saveProof(db, approverCtx(ws), { customerName: "Acme", outcomeMetric: "cut onboarding from 3 weeks to 1", quote: null, permission: null });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.message).toBe(PROOF_MESSAGES.needPermission);
    expect(await count(db, "select * from proof_items")).toBe(0);
    expect((await saveProof(db, approverCtx(ws), { customerName: "Acme", outcomeMetric: "cut onboarding from 3 weeks to 1", quote: "We ramp in a week now", permission: "named" })).ok).toBe(true);
    expect((await listProof(db, ws)).map((p) => p.permission)).toEqual(["named"]);
  });

  // @spec: prompts/BP-18-pipeline-proof.md "Proof: marked anonymized → the customer is not named in a draft; no permission recorded → no draft names the customer"
  it("anonymized never names the customer; none is never used; named shows the name", () => {
    const base = { id: "p", customerName: "Acme", outcomeMetric: "cut onboarding from 3 weeks to 1", quote: "We ramp in a week now" };
    expect(draftLine({ ...base, permission: "named" })).toContain("Acme");
    expect(draftLine({ ...base, permission: "anonymized" })).not.toContain("Acme");
    expect(draftLine({ ...base, permission: "logo" })).not.toContain("Acme");
    expect(draftLine({ ...base, permission: "none" })).toBeNull();
  });

  // @spec: prompts/BP-18-pipeline-proof.md "permission lowered after drafts were written → those drafts are voided and flagged for review (F-S6-15)"
  it("lowering a permission voids the unsent steps of accounts whose hypothesis used the proof", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const p = await saveProof(db, approverCtx(ws), { customerName: "Acme", outcomeMetric: "cut onboarding", quote: null, permission: "named" });
    const proofId = p.ok ? p.data!.proofId : "";
    const acc = (await db.raw.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, name) values ($1, 'x.example.com', 'X') returning id", [ws])).rows[0].id;
    await db.raw.query("insert into account_hypotheses (workspace_id, account_id, sentence, why_you_proof) values ($1, $2, 'They need faster ramp', $3)", [ws, acc, proofId]);
    const seq = (await db.raw.query<{ id: string }>("insert into sequences (workspace_id, account_id, version) values ($1, $2, 1) returning id", [ws, acc])).rows[0].id;
    await db.raw.query("insert into sequence_steps (workspace_id, sequence_id, step_no, day_offset, channel, status, idempotency_key) values ($1, $2, 1, 0, 'email', 'draft', 'k1')", [ws, seq]);
    const r = await setProofPermission(db, approverCtx(ws), { proofId, permission: "anonymized", nowMs: T0 });
    expect(r.ok && r.data!.voided).toBe(1);
    const st = (await db.query<{ status: string; unusual_reasons: string[] }>("select status, unusual_reasons from sequence_steps")).rows[0];
    expect(st).toEqual({ status: "blocked", unusual_reasons: ["proof_permission_lowered"] });
  });
});
