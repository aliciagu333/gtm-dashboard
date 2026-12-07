// BP-09 acceptance: single approval (GC-A1, GC-A6), the content hash the Owner saw (UI-10, EM-16),
// two tabs at once (DB-35), double submit (UI-15) and the account state machine guard (D410).
// Approval makes no external call (JOB-19). Nothing here sends.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0 } from "../support/drafting";
import { approverCtx, jobCtx, agentCtx, seedSequence, count } from "../support/approval";
import { approveSequence } from "@/lib/approval/approve";
import { storedSequenceHash, sequenceContentHash, checkApprovalHash } from "@/lib/approval/hash";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("only the signed-in Owner's click approves (GC-A1, GC-A6)", () => {
  // @spec: prompts/BP-09-owner-approval.md "Given an approval attempt from a job, an agent, or a page without the signed-in Owner's click Then it is refused and no row is written (GC-A1)."
  it("a job, an agent, no click, or no Google session is refused and writes no approval", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    const attempts = [
      jobCtx(s.ws),
      agentCtx(s.ws),
      approverCtx(s.ws, { gesture: null }),
      approverCtx(s.ws, { session: null }),
      approverCtx(s.ws, { session: { signedIn: false, email: "founder@lane.example.com" } }),
    ];
    for (const ctx of attempts) {
      const r = await approveSequence(db, ctx, { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
      expect(r.ok).toBe(false);
    }
    expect(await count(db, "select * from approvals")).toBe(0);
    const steps = await db.query<{ status: string }>("select status from sequence_steps where sequence_id = $1", [s.sequenceId]);
    expect(steps.rows.every((x) => x.status === "ready")).toBe(true);
  });

  // @spec: prompts/BP-09-owner-approval.md "v1 has one founder per workspace (D118): every control here is the Owner's"
  it("an Admin, Member or Viewer role is forbidden (the permissions map keeps their rules for BP-32)", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    for (const role of ["admin", "member", "viewer"] as const) {
      const r = await approveSequence(db, approverCtx(s.ws, { role }), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
      expect(r).toMatchObject({ ok: false, code: "forbidden" });
    }
    expect(await count(db, "select * from approvals")).toBe(0);
  });

  // @spec: prompts/BP-09-owner-approval.md "Given a background job When it calls the approval function or inserts an approval row directly Then the database rejects it (GC-A6)."
  it("a direct insert into approvals is rejected by the database", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    const hash = await storedSequenceHash(db, s.sequenceId);
    await expect(
      db.query(
        "insert into approvals (workspace_id, subject_type, subject_id, subject_version, method, content_hash, rule_version) values ($1, 'sequence', $2, 1, 'single', $3, 'v1')",
        [s.ws, s.sequenceId, hash],
      ),
    ).rejects.toThrow();
    expect(await count(db, "select * from approvals")).toBe(0);
  });

  // @spec: prompts/BP-09-owner-approval.md "| DECK.approve | \"Approve\" (A) | Owner | Card ready, not unusual or evidence opened | Presses it | Toast \"Approved. First email {day time} their time to {name}. Undo\"; next card | approvals row (single, content hash); steps approved; audit row |"
  it("DECK.approve writes one single approval with the content hash, approves every step and the account, and audits", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { steps: 3, linkedin: 1 });
    const r = await approveSequence(db, approverCtx(s.ws, { gesture: "key" }), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data!.toast).toMatch(/^Approved\. First email [A-Z][a-z]+day \d{1,2}:\d{2} (am|pm) their time to Dana Reyes\. Undo$/);
    const a = await db.query<{ method: string; content_hash: string; subject_version: number; undone_at: string | null; bulk_batch_id: string | null }>(
      "select method, content_hash, subject_version, undone_at, bulk_batch_id from approvals",
    );
    expect(a.rows).toHaveLength(1);
    expect(a.rows[0]).toMatchObject({ method: "single", subject_version: 1, undone_at: null, bulk_batch_id: null });
    expect(a.rows[0].content_hash).toBe(await storedSequenceHash(db, s.sequenceId));
    const steps = await db.query<{ status: string }>("select status from sequence_steps where sequence_id = $1", [s.sequenceId]);
    expect(steps.rows.map((x) => x.status)).toEqual(["approved", "approved", "approved", "approved"]);
    expect((await db.query<{ status: string }>("select status from accounts where id = $1", [s.accountId])).rows[0].status).toBe("approved");
    expect(await count(db, "select * from audit_log where action like 'approval.%'")).toBeGreaterThanOrEqual(1);
    expect(await count(db, "select * from sends")).toBe(0);
  });
});

describe("the approval covers exactly what the Owner saw (UI-10, EM-16, DB-35, UI-15)", () => {
  // @spec: prompts/BP-09-owner-approval.md "Given the client sends altered content with an approval request Then the approval function ignores it and hashes the stored content (UI-10)."
  it("client-supplied body or hash is ignored; the worker hashes the stored content", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    const tampered = { sequenceId: s.sequenceId, version: 1, nowMs: T0, body: "Buy now", subject: "x", contentHash: "0".repeat(64) } as never;
    const r = await approveSequence(db, approverCtx(s.ws), tampered);
    expect(r.ok).toBe(true);
    const h = (await db.query<{ content_hash: string }>("select content_hash from approvals")).rows[0].content_hash;
    expect(h).not.toBe("0".repeat(64));
    expect(h).toBe(await storedSequenceHash(db, s.sequenceId));
    const bodies = await db.query<{ body: string }>("select body from message_bodies where body = 'Buy now'");
    expect(bodies.rows).toEqual([]);
  });

  // @spec: prompts/BP-09-owner-approval.md "Content hash over the exact sequence shown, computed by the database worker"
  it("a stale version is refused as stale_version and nothing is approved", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    await db.query("update sequences set version = 2 where id = $1", [s.sequenceId]);
    const r = await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    expect(r).toMatchObject({ ok: false, code: "stale_version" });
    if (!r.ok) expect(r.message).toBe("This changed. Review again");
    expect(await count(db, "select * from approvals")).toBe(0);
  });

  // @spec: prompts/BP-09-owner-approval.md "Given two Owner tabs pressing Approve at the same moment Then exactly one approval exists (DB-35)."
  it("two tabs approving at once make exactly one approval; the other gets already_approved", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    const [a, b] = await Promise.all([
      approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 }),
      approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 }),
    ]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    const loser = a.ok ? b : a;
    expect(loser).toMatchObject({ ok: false, code: "already_approved" });
    expect(await count(db, "select * from approvals")).toBe(1);
  });

  // @spec: docs/spec/BUG_PREVENTION.md "Given a sequence, when approve fires 5 times in 50 ms (Promise race in the test), then 1 approval row and 4 `already_approved`"
  it("five approvals in a burst make one row and four already_approved (UI-15)", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    const rs = await Promise.all(Array.from({ length: 5 }, () => approveSequence(db!, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 })));
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    expect(rs.filter((r) => !r.ok && r.code === "already_approved")).toHaveLength(4);
    expect(await count(db, "select * from approvals")).toBe(1);
  });

  // @spec: docs/spec/BUG_PREVENTION.md "Given an approved draft, When any byte of subject/body/to changes, Then canSend returns APPROVAL_HASH_MISMATCH"
  it("the hash covers subject, body and recipients byte for byte (EM-16)", async () => {
    const base = { steps: [{ stepNo: 1, channel: "email" as const, to: ["dana@brightwell.example.com"], subject: "support onboarding", body: "Hi Dana,\n\nShort note.\n\nAvery" }] };
    const h = await sequenceContentHash(base);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(await sequenceContentHash(structuredClone(base))).toBe(h);
    const variants = [
      { ...base, steps: [{ ...base.steps[0], subject: "support onboarding " }] },
      { ...base, steps: [{ ...base.steps[0], body: base.steps[0].body.replace("Short", "short") }] },
      { ...base, steps: [{ ...base.steps[0], to: ["dana@brightwell.example.org"] }] },
    ];
    for (const v of variants) {
      expect(await sequenceContentHash(v)).not.toBe(h);
      expect(await checkApprovalHash({ approvedHash: h, parts: v })).toMatchObject({ ok: false, code: "APPROVAL_HASH_MISMATCH" });
    }
    expect(await checkApprovalHash({ approvedHash: h, parts: base })).toEqual({ ok: true });
  });
});

describe("account state machine guard (D410, DATA_MODEL §4)", () => {
  // @spec: prompts/BP-09-owner-approval.md "add to BP-05a's account trigger the guards that need an approval (awaiting_owner → approved only with a live Owner approval"
  it("awaiting_owner → approved is rejected without a live Owner approval", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    await expect(db.query("update accounts set status = 'approved' where id = $1", [s.accountId])).rejects.toThrow(/approv/i);
    const hist = await db.query("select * from account_status_history where account_id = $1 and \"to\" = 'approved'", [s.accountId]);
    expect(hist.rows).toEqual([]);
  });

  // @spec: docs/spec/BUG_PREVENTION.md "Given 1,200 approved steps, Then approving made 0 Gmail and 0 model calls, and the job queue holds at most one job per step"
  it("approval makes no external call and queues no send (JOB-19)", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { steps: 4 });
    const realFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      throw new Error("no network in approval");
    }) as typeof fetch;
    try {
      expect((await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 })).ok).toBe(true);
    } finally {
      globalThis.fetch = realFetch;
    }
    expect(calls).toBe(0);
    expect(await count(db, "select * from sends")).toBe(0);
    expect(await count(db, "select * from jobs")).toBeLessThanOrEqual(4);
  });
});
