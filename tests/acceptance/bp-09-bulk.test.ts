// BP-09 acceptance: bulk approve (F-S3-17) — eligibility (GC-A4), hold-backs (GC-A5), the summary
// always first with start dates under the mailbox cap, all-or-nothing per account (DB-46, DB-39),
// never hidden or ineligible rows (UI-58), Cancel/Esc, and Undo by batch.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, ownerCtx } from "../support/drafting";
import { approverCtx, jobCtx, seedEligible, seedSequence, seedFit, setRegulated, emailBody, count } from "../support/approval";
import { openBulkSummary, confirmBulk, cancelBulk, undoBulk, bulkAvailable } from "@/lib/approval/bulk";
import { bulkEligibility, planStarts, HOLD_LABELS, FRESH_TRIGGER_DAYS } from "@/lib/approval/rules";
import { editStep } from "@/lib/queue/edit";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const ok = {
  kind: "sequence" as const,
  met: 8,
  requiredMet: true,
  triggerAgeDays: 10,
  regulated: false,
  whyThemSourced: true,
  whyNowSourced: true,
  complianceKnown: true,
  newSegment: false,
  editedByOthers: false,
  unusual: [] as string[],
};
const reasons = (r: { ineligible: string[]; held: string[] }) => [...r.ineligible, ...r.held];

describe("eligibility and hold-backs are pure rules (GC-A4, GC-A5)", () => {
  // @spec: prompts/BP-09-owner-approval.md "Given an account at 6 of 10, or without a fresh trigger, or missing a required criterion When \"Approve all\" runs Then it is not approved (GC-A4)."
  it("6 of 10, no fresh trigger, a missing required criterion or an unsourced Why is not eligible", () => {
    expect(bulkEligibility(ok)).toEqual({ eligible: true, ineligible: [], held: [] });
    expect(bulkEligibility({ ...ok, met: 7 }).eligible).toBe(true);
    const six = bulkEligibility({ ...ok, met: 6 });
    expect(six.eligible).toBe(false);
    expect(reasons(six)).toContain("below_7");
    const stale = bulkEligibility({ ...ok, triggerAgeDays: 31 });
    expect(stale.eligible).toBe(false);
    expect(reasons(stale)).toContain("no_fresh_trigger");
    expect(bulkEligibility({ ...ok, triggerAgeDays: null }).eligible).toBe(false);
    expect(bulkEligibility({ ...ok, triggerAgeDays: 30 }).eligible).toBe(true);
    const req = bulkEligibility({ ...ok, requiredMet: false });
    expect(req.eligible).toBe(false);
    expect(reasons(req)).toContain("required_missing");
    expect(bulkEligibility({ ...ok, whyNowSourced: false }).eligible).toBe(false);
    expect(bulkEligibility({ ...ok, whyThemSourced: false }).eligible).toBe(false);
  });

  // @spec: docs/DECISIONS.md "fresh trigger ≤30 days (90 regulation) for tier A and bulk"
  it("a regulated workspace allows a trigger up to 90 days", () => {
    expect(FRESH_TRIGGER_DAYS).toEqual({ default: 30, regulated: 90 });
    expect(bulkEligibility({ ...ok, regulated: true, triggerAgeDays: 90 }).eligible).toBe(true);
    expect(bulkEligibility({ ...ok, regulated: true, triggerAgeDays: 91 }).eligible).toBe(false);
  });

  // @spec: docs/spec/GUARDRAILS_CODE.md "Bulk holds back: a new segment, edits by anyone but the Owner, a missing required criterion, unknown compliance in a regulated workspace, and the F-S3-15 unusual items"
  it("new segment, others' edits, unknown compliance (regulated) and every unusual item are held back", () => {
    expect(bulkEligibility({ ...ok, newSegment: true }).held).toContain("new_segment");
    expect(bulkEligibility({ ...ok, editedByOthers: true }).held).toContain("edited_by_others");
    expect(bulkEligibility({ ...ok, regulated: true, complianceKnown: false }).held).toContain("compliance_unknown");
    expect(bulkEligibility({ ...ok, regulated: false, complianceKnown: false }).eligible).toBe(true);
    for (const u of ["new_claim_type", "c_level_first_touch", "eu_uk_ca_recipient", "money_claim", "inbound_influenced", "new_sending_domain"]) {
      const r = bulkEligibility({ ...ok, unusual: [u] });
      expect(r.eligible).toBe(false);
      expect(r.held).toContain(u);
    }
    expect(HOLD_LABELS.compliance_unknown).toBe("Compliance not verified");
  });

  // @spec: docs/spec/GUARDRAILS_CODE.md "Each reply needs its own Owner approval and is never bulk-approved"
  it("a reply is never bulk-eligible", () => {
    const r = bulkEligibility({ ...ok, kind: "reply" as never });
    expect(r.eligible).toBe(false);
    expect(reasons(r)).toContain("reply");
  });

  // @spec: prompts/BP-09-owner-approval.md "the first and last start dates keep every day's total sends within the mailbox cap (F-S3-17)"
  it("planStarts staggers start dates so no day exceeds the cap, counting sends already planned", () => {
    const accounts = Array.from({ length: 12 }, (_, i) => ({ id: `a${i}`, emailOffsets: [0, 4, 9, 15] }));
    const p = planStarts({ accounts, cap: 10, startDay: "2026-12-11", used: { "2026-12-11": 6 } });
    expect(Object.keys(p.starts).sort()).toEqual(accounts.map((a) => a.id).sort());
    for (const [day, n] of Object.entries(p.perDay)) expect(n, day).toBeLessThanOrEqual(10);
    expect(p.perDay["2026-12-11"]).toBeLessThanOrEqual(10);
    expect(p.firstStart <= p.lastStart).toBe(true);
    expect(p.firstStart >= "2026-12-11").toBe(true);
    const tight = planStarts({ accounts: accounts.slice(0, 3), cap: 1, startDay: "2026-12-11" });
    for (const n of Object.values(tight.perDay)) expect(n).toBeLessThanOrEqual(1);
  });
});

describe("Approve all against the database (F-S3-17)", () => {
  // @spec: prompts/BP-09-owner-approval.md "Given a bulk approve of 12 eligible accounts When the summary opens Then it is always shown before anything is approved, lists every company, person, email and LinkedIn step, and the first and last start dates keep every day's total sends within the mailbox cap (F-S3-17)."
  it("the summary comes first, lists everything, approves nothing and keeps every day under the cap", async () => {
    db = await openMemoryDb();
    const seeded = [];
    for (let i = 0; i < 12; i++) seeded.push(await seedEligible(db, { steps: 3, linkedin: 1, domain: `co${i}.example.com` }));
    const ws = seeded[0].ws;
    expect(await bulkAvailable(db, ws, { nowMs: T0 })).toBe(true);
    const r = await openBulkSummary(db, approverCtx(ws), { nowMs: T0 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const sum = r.data!;
    expect(await count(db, "select * from approvals")).toBe(0);
    expect(sum.eligible).toHaveLength(12);
    expect(sum.totals).toEqual({ companies: 12, people: 12, emails: 36, linkedin: 12 });
    expect(sum.eligible.map((e) => e.company).sort()).toEqual(seeded.map((_, i) => `co${i}.example.com`).sort());
    for (const e of sum.eligible) expect(e.people.map((p) => p.name)).toEqual(["Dana Reyes"]);
    expect(sum.cap).toBeGreaterThan(0);
    expect(sum.cap).toBeLessThanOrEqual(30);
    for (const n of Object.values(sum.perDay)) expect(n).toBeLessThanOrEqual(sum.cap);
    expect(sum.firstStart <= sum.lastStart).toBe(true);
    expect(sum.buttonLabel).toBe("Approve 12");
    const draft = await db.query<{ status: string }>("select status from bulk_batches where id = $1", [sum.batchId]);
    expect(draft.rows).toEqual([{ status: "draft" }]);
  });

  // @spec: prompts/BP-09-owner-approval.md "| BULK.confirm | \"Approve N\" in the summary | Owner | Summary shown | Presses it | Result: \"N approved, M held back\"; focus returns | One approval per account, all or nothing per account; audit rows |"
  it("confirm writes one bulk approval per account under the batch and reports N approved, M held back", async () => {
    db = await openMemoryDb();
    const a = await seedEligible(db, { domain: "alpha.example.com" });
    await seedEligible(db, { domain: "beta.example.com" });
    const c = await seedSequence(db, { domain: "gamma.example.com" });
    await seedFit(db, c, { met: 6 });
    const sum = await openBulkSummary(db, approverCtx(a.ws), { nowMs: T0 });
    if (!sum.ok) throw new Error(sum.message);
    expect(sum.data!.eligible).toHaveLength(2);
    expect(sum.data!.heldBack.map((h) => h.company)).not.toContain("gamma.example.com");
    const r = await confirmBulk(db, approverCtx(a.ws), { batchId: sum.data!.batchId, nowMs: T0 });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data!.message).toBe(`2 approved, ${sum.data!.heldBack.length} held back`);
    const rows = await db.query<{ method: string; bulk_batch_id: string }>("select method, bulk_batch_id from approvals");
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows.every((x) => x.method === "bulk" && x.bulk_batch_id === sum.data!.batchId)).toBe(true);
    expect((await db.query<{ status: string }>("select status from accounts where id = $1", [c.accountId])).rows[0].status).toBe("awaiting_owner");
    expect(await count(db, "select * from audit_log where action like 'approval.bulk%'")).toBeGreaterThanOrEqual(1);
    expect(await count(db, "select * from sends")).toBe(0);
  });

  // @spec: prompts/BP-09-owner-approval.md "Given a regulated workspace with one account whose compliance is unknown When \"Approve all\" opens Then the button reads \"Approve N−1\" and the account is labelled \"Compliance not verified\""
  it("regulated workspace: the compliance-unknown account is held back and the button reads Approve N−1", async () => {
    db = await openMemoryDb();
    const first = await seedEligible(db, { domain: "one.example.com" });
    await setRegulated(db, first.ws);
    await seedEligible(db, { domain: "two.example.com" });
    await seedEligible(db, { domain: "three.example.com", compliance: "unknown" });
    const r = await openBulkSummary(db, approverCtx(first.ws), { nowMs: T0 });
    if (!r.ok) throw new Error(r.message);
    expect(r.data!.buttonLabel).toBe("Approve 2");
    const held = r.data!.heldBack.find((h) => h.company === "three.example.com");
    expect(held?.label).toBe("Compliance not verified");
  });

  // @spec: prompts/BP-09-owner-approval.md "Given a tier A account without a fresh trigger (≤30 days) Then it is never in a bulk approve and never sends without the Owner's own approval (F-S2-20, GC-A4 re-test)."
  it("a 9-of-10 account with a 45-day-old trigger is never in the batch", async () => {
    db = await openMemoryDb();
    await seedEligible(db, { domain: "fresh1.example.com" });
    await seedEligible(db, { domain: "fresh2.example.com" });
    const old = await seedEligible(db, { domain: "stale.example.com", met: 9, triggerAgeDays: 45 });
    const r = await openBulkSummary(db, approverCtx(old.ws), { nowMs: T0 });
    if (!r.ok) throw new Error(r.message);
    expect(r.data!.eligible.map((e) => e.accountId)).not.toContain(old.accountId);
    await confirmBulk(db, approverCtx(old.ws), { batchId: r.data!.batchId, nowMs: T0 });
    expect(await count(db, "select * from approvals where subject_id = $1", [old.sequenceId])).toBe(0);
    expect((await db.query<{ status: string }>("select status from accounts where id = $1", [old.accountId])).rows[0].status).toBe("awaiting_owner");
  });

  // @spec: prompts/BP-09-owner-approval.md "Given a bulk approve where one account fails a check mid-way Then that account is excluded and named, the others are approved, and no account is half-approved (DB-46)."
  it("an account that changes after the summary opens is excluded and named; no account is half-approved", async () => {
    db = await openMemoryDb();
    const a = await seedEligible(db, { domain: "keep1.example.com", steps: 3 });
    const b = await seedEligible(db, { domain: "keep2.example.com", steps: 3 });
    const c = await seedEligible(db, { domain: "edited.example.com", steps: 3 });
    const sum = await openBulkSummary(db, approverCtx(a.ws), { nowMs: T0 });
    if (!sum.ok) throw new Error(sum.message);
    expect(sum.data!.eligible).toHaveLength(3);
    // Another tab edits account C's step 2 while the summary is open (DB-39: stale version).
    expect((await editStep(db, ownerCtx(a.ws), { stepId: c.stepIds[1], body: emailBody("Edited in another tab.") })).ok).toBe(true);
    const r = await confirmBulk(db, approverCtx(a.ws), { batchId: sum.data!.batchId, nowMs: T0 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data!.approved.sort()).toEqual([a.accountId, b.accountId].sort());
    expect(r.data!.excluded).toEqual([expect.objectContaining({ accountId: c.accountId, company: "edited.example.com" })]);
    for (const s of [a, b, c]) {
      const st = (await db.query<{ status: string }>("select distinct status from sequence_steps where sequence_id = $1", [s.sequenceId])).rows.map((x) => x.status);
      expect(st, s.accountId).toHaveLength(1);
    }
  });

  // @spec: docs/spec/BUG_PREVENTION.md "Given 10 selected incl. 2 replies, when bulk approved, then 8 approved, 2 rejected, and the message names them"
  it("a selection with 2 replies approves the 8 accounts and names the 2 replies as rejected (UI-58)", async () => {
    db = await openMemoryDb();
    const accs = [];
    for (let i = 0; i < 8; i++) accs.push(await seedEligible(db, { domain: `sel${i}.example.com` }));
    const ws = accs[0].ws;
    const replyIds: string[] = [];
    // D413: each reply comes from an account outside the selection, so BP-07's reply stop (GC-C1) does not
    // cancel a selected account's steps; the replies are still selected and must be rejected and named.
    const repliers = [await seedSequence(db, { domain: "selreply0.example.com" }), await seedSequence(db, { domain: "selreply1.example.com" })];
    for (let i = 0; i < 2; i++) {
      replyIds.push(
        (
          await db.query<{ id: string }>(
            "insert into replies (workspace_id, account_id, person_id, gmail_message_id, thread_id, from_address, received_at, is_auto_reply) values ($1, $2, $3, $4, $5, $6, now(), false) returning id",
            [ws, repliers[i].accountId, repliers[i].personId, `g-${i}`, `t-${i}`, `dana@sel${i}.example.com`],
          )
        ).rows[0].id,
      );
    }
    const items = [...accs.map((a) => ({ kind: "sequence" as const, id: a.sequenceId })), ...replyIds.map((id) => ({ kind: "reply" as const, id }))];
    const sum = await openBulkSummary(db, approverCtx(ws), { nowMs: T0, items });
    if (!sum.ok) throw new Error(sum.message);
    expect(sum.data!.eligible).toHaveLength(8);
    expect(sum.data!.excluded.map((e) => e.id).sort()).toEqual([...replyIds].sort());
    expect(sum.data!.excluded.every((e) => e.reason === "reply")).toBe(true);
    const r = await confirmBulk(db, approverCtx(ws), { batchId: sum.data!.batchId, nowMs: T0 });
    if (!r.ok) throw new Error(r.message);
    expect(r.data!.approved).toHaveLength(8);
    expect(await count(db, "select * from approvals where subject_type = 'reply'")).toBe(0);
  });

  // @spec: prompts/BP-09-owner-approval.md "Given \"Cancel\" or Esc in the bulk summary Then nothing is approved and focus returns to \"Approve all\" (BULK.cancel)."
  it("BULK.cancel approves nothing and closes the batch", async () => {
    db = await openMemoryDb();
    const a = await seedEligible(db, { domain: "c1.example.com" });
    await seedEligible(db, { domain: "c2.example.com" });
    const sum = await openBulkSummary(db, approverCtx(a.ws), { nowMs: T0 });
    if (!sum.ok) throw new Error(sum.message);
    expect((await cancelBulk(db, approverCtx(a.ws), { batchId: sum.data!.batchId })).ok).toBe(true);
    expect(await count(db, "select * from approvals")).toBe(0);
    expect((await db.query<{ status: string }>("select status from bulk_batches")).rows).toEqual([{ status: "cancelled" }]);
    const late = await confirmBulk(db, approverCtx(a.ws), { batchId: sum.data!.batchId, nowMs: T0 });
    expect(late.ok).toBe(false);
    expect(await count(db, "select * from approvals")).toBe(0);
  });

  // @spec: prompts/BP-09-owner-approval.md "| BULK.open | \"Approve all\" | Owner | 2+ eligible accounts | Presses it | Summary; focus on its heading | bulk_batches draft | 0 eligible: hidden |"
  it("Approve all is available only with 2+ eligible accounts, and only to the Owner's click", async () => {
    db = await openMemoryDb();
    const a = await seedEligible(db, { domain: "only.example.com" });
    expect(await bulkAvailable(db, a.ws, { nowMs: T0 })).toBe(false);
    await seedEligible(db, { domain: "second.example.com" });
    expect(await bulkAvailable(db, a.ws, { nowMs: T0 })).toBe(true);
    const fromJob = await openBulkSummary(db, jobCtx(a.ws), { nowMs: T0 });
    expect(fromJob.ok).toBe(false);
    const admin = await openBulkSummary(db, approverCtx(a.ws, { role: "admin" }), { nowMs: T0 });
    expect(admin).toMatchObject({ ok: false, code: "forbidden" });
    const sum = await openBulkSummary(db, approverCtx(a.ws), { nowMs: T0 });
    if (!sum.ok) throw new Error(sum.message);
    expect((await confirmBulk(db, jobCtx(a.ws), { batchId: sum.data!.batchId, nowMs: T0 })).ok).toBe(false);
    expect(await count(db, "select * from approvals")).toBe(0);
  });

  // @spec: docs/spec/BUG_PREVENTION.md "Undo by batch_id reverts exactly those"
  it("Undo by batch reverts exactly the batch's accounts", async () => {
    db = await openMemoryDb();
    const single = await seedEligible(db, { domain: "single.example.com" });
    await approveSequenceFor(db, single);
    const a = await seedEligible(db, { domain: "b1.example.com" });
    const b = await seedEligible(db, { domain: "b2.example.com" });
    const sum = await openBulkSummary(db, approverCtx(a.ws), { nowMs: T0 });
    if (!sum.ok) throw new Error(sum.message);
    await confirmBulk(db, approverCtx(a.ws), { batchId: sum.data!.batchId, nowMs: T0 });
    const u = await undoBulk(db, approverCtx(a.ws), { batchId: sum.data!.batchId, nowMs: T0 });
    expect(u.ok).toBe(true);
    const live = await db.query<{ subject_id: string }>("select subject_id from approvals where undone_at is null");
    expect(live.rows.map((x) => x.subject_id)).toEqual([single.sequenceId]);
    for (const s of [a, b]) expect((await db.query<{ status: string }>("select status from accounts where id = $1", [s.accountId])).rows[0].status).toBe("awaiting_owner");
  });
});

async function approveSequenceFor(d: Db, s: { ws: string; sequenceId: string }) {
  const { approveSequence } = await import("@/lib/approval/approve");
  const r = await approveSequence(d, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
  if (!r.ok) throw new Error(r.message);
}
