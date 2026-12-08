// BP-23 tests-first (tests-ahead draft): per-person requests (F-S9-05, DB-97, DB-98, D560, D564).
// The Owner logs a request (due in 30 days); completing an erasure deletes the person, claims,
// bodies, replies, kit mentions and run-log entries, leaves every audit row untouched (they hold
// only opaque ids and salted hashes) and appends a `person_erased` row, takes and verifies a fresh
// backup before deleting every older Drive version, and writes the hashed identifier to
// erasure_log, the device keep store and the add-only Drive erasure file, which every open and
// restore replays before anyone can read people.
//
// Module API these tests fix for the builder:
//   @/lib/rights/dsr
//     logDsr(db, ctx, { personId | email, type: "export" | "delete", idempotencyId, nowMs }) -> ActionResult<{ id, dueAtMs }>
//     listDsr(db, ws) -> { id, type, status: "open" | "in_progress" | "done", dueAtMs, doneAtMs }[]
//     completeDsr(db, ctx, { requestId, signIn, drive, keep, backup: { takeAndVerify(): Promise<{ verified, fileId }> },
//                 idempotencyId, nowMs }) -> ActionResult<{ status, message }>
//     exportPerson(db, { ws, personId, signIn }) -> { ok: true, bytes: Uint8Array } | { ok: false, code: "needs_sign_in" }
//   @/lib/rights/keep-store  openKeepStore(backend).read(), applyKeepOnOpen(db, { keep, drive })
//   tooling/checks/audit-pii.mjs  scanAuditWriters({ root, paths? }) -> { ok, violations }
//     (an auditAppend whose subject or detail carries a name, email, domain or body; fixture
//      tooling/rail-fixtures/audit-with-email.ts)
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, snapshot, reopen, type Db } from "../support/db";
import { ROOT, fixture } from "../support/helpers";
import { memoryBackend } from "../../src/lib/ai/keystore";
import { verifyAuditChain } from "../../src/lib/db/audit";
import { DAY, T0, ERASE, FRESH, STALE, count, namedDrive, readZip, scanForPerson, seedPersonEverywhere } from "../support/data-rights";
import { seedSequence } from "../support/approval";
import { logDsr, listDsr, completeDsr, exportPerson } from "@/lib/rights/dsr";
import { openKeepStore, applyKeepOnOpen } from "@/lib/rights/keep-store";
import { createSuppressor } from "@/lib/suppression/suppress";
import { createSuppressionChecker } from "@/lib/suppression/check";
import { scanAuditWriters } from "../../tooling/checks/audit-pii.mjs";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});
const owner = (ws: string) => ({ role: "owner" as const, ws, actorId: null });
let idem = 0;
const key = () => `bp23-dsr-${++idem}`;

/** A person everywhere, two older Drive backup versions (recorded in `backups`) and a fresh-backup fake. */
async function rig(opts: { verifyOk?: boolean } = {}) {
  db = await openMemoryDb();
  const p = await seedPersonEverywhere(db);
  const drive = namedDrive();
  const older: string[] = [];
  for (const [i, n] of ["backup-old-1.gtmb", "backup-old-2.gtmb"].entries()) {
    const id = drive.put(n, `dump with ${ERASE.email}`);
    older.push(id);
    await db.query("insert into backups (backup_id, change_counter, device_id, checksum, drive_file_id, verified_at) values ($1, $2, 'dev-1', 'c', $3, now())", [
      `b-${i}`,
      i + 1,
      id,
    ]);
  }
  const keep = memoryBackend();
  let freshId: string | null = null;
  const backup = {
    takeAndVerify: async () => {
      freshId = drive.put("backup-fresh.gtmb", "fresh dump without the person");
      return { verified: opts.verifyOk !== false, fileId: freshId };
    },
  };
  const logged = await logDsr(db, owner(p.ws), { personId: p.personId, type: "delete", idempotencyId: key(), nowMs: T0 });
  expect(logged.ok).toBe(true);
  const requestId = (logged.ok && logged.data ? logged.data.id : "") as string;
  const complete = (over: Record<string, unknown> = {}) =>
    completeDsr(db!, owner(p.ws), { requestId, signIn: FRESH, drive: drive.transport, keep, backup, idempotencyId: key(), nowMs: T0 + DAY, ...over });
  return { p, drive, older, keep, requestId, complete, freshId: () => freshId };
}

describe("BP-23 per-person requests (F-S9-05)", () => {
  it("a logged request is listed with a due date 30 days out and an audit row", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "Request listed with due date (+30 days)"
    const r = await rig();
    const list = await listDsr(db!, r.p.ws);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ type: "delete", status: "open", dueAtMs: T0 + 30 * DAY, doneAtMs: null });
    expect(await count(db!, "select 1 from dsr_requests")).toBe(1);
    expect(await count(db!, "select 1 from audit_log where action like 'dsr%'")).toBeGreaterThanOrEqual(1);
  });

  it("a request for someone not found by id is matched by email hash", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "Person not found: searches by email hash"
    db = await openMemoryDb();
    const p = await seedPersonEverywhere(db);
    const byEmail = await logDsr(db, owner(p.ws), { email: ` ${ERASE.email.toUpperCase()} `, type: "export", idempotencyId: key(), nowMs: T0 });
    expect(byEmail.ok).toBe(true);
    const row = (await db.query<{ person_ref: string }>("select person_ref::text as person_ref from dsr_requests")).rows[0];
    expect(row.person_ref).not.toContain("@");
  });

  it("erasure deletes the person from every table and the run log, within 30 days", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "Given a per-person erasure request Then it completes within 30 days, deletes the person, claims, bodies, replies, kit mentions and run-log entries, replaces older Drive backup versions, and leaves audit rows untouched (opaque ids only) while the hash chain still verifies (F-S9-05, DB-97)"
    const r = await rig();
    expect(await scanForPerson(db!)).not.toEqual([]);
    const res = await r.complete();
    expect(res.ok).toBe(true);
    expect(await scanForPerson(db!)).toEqual([]);
    expect(await count(db!, "select 1 from people where id = $1", [r.p.personId])).toBe(0);
    expect(await count(db!, "select 1 from agent_runs where id = $1", [r.p.runId])).toBe(0);
    expect(await count(db!, "select 1 from replies where id = $1", [r.p.replyId])).toBe(0);
    expect(await count(db!, "select 1 from sequence_steps where person_id = $1", [r.p.personId])).toBe(0);
    const [req] = await listDsr(db!, r.p.ws);
    expect(req.status).toBe("done");
    expect(req.doneAtMs! - T0).toBeLessThanOrEqual(30 * DAY);
  });

  it("older Drive versions are deleted only after a fresh backup verifies", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "Order: take and verify a fresh backup (DB-111), then delete every older Drive version that held the person"
    const r = await rig();
    await r.complete();
    const left = [...r.drive.files.keys()];
    for (const id of r.older) expect(left).not.toContain(id);
    expect(left).toContain(r.freshId());
  });

  it("if the fresh backup fails to verify, the request stays In progress and no Drive version is deleted", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "if verification fails the request stays In progress and nothing is deleted"
    const r = await rig({ verifyOk: false });
    await r.complete();
    for (const id of r.older) expect([...r.drive.files.keys()]).toContain(id);
    expect((await listDsr(db!, r.p.ws))[0].status).toBe("in_progress");
  });

  it("someone who also opted out stays suppressed, and the confirmation says so and names the founder's own Gmail", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "Person also opted out: suppression kept and stated"
    const r = await rig();
    await createSuppressor(db!, { drive: r.drive.transport }).suppress(r.p.ws, { email: ERASE.email }, "reply_opt_out");
    const res = await r.complete();
    expect(res.ok).toBe(true);
    const msg = res.ok && res.data ? (res.data as { message: string }).message : "";
    expect(msg).toMatch(/do-not-email|suppress|opted out/i);
    expect(msg).toMatch(/Gmail/);
    expect(await createSuppressionChecker(db!).isSuppressed(r.p.ws, { email: ERASE.email })).toBe(true);
  });

  it("without a Google sign-in click in the last 5 minutes nothing is erased", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "export, deletion and every DSR completion call it"
    const r = await rig();
    const res = await r.complete({ signIn: STALE });
    expect(res.ok).toBe(false);
    expect(await count(db!, "select 1 from people where id = $1", [r.p.personId])).toBe(1);
    expect((await listDsr(db!, r.p.ws))[0].status).toBe("open");
  });

  it("a per-person export holds that person's data and nobody else's", async () => {
    // @spec: docs/design/FEATURES.md "per-person export/delete within 30 days"
    db = await openMemoryDb();
    const p = await seedPersonEverywhere(db);
    const other = await seedSequence(db, { personName: "Tobias Wren" });
    expect((await exportPerson(db, { ws: p.ws, personId: p.personId, signIn: STALE })).ok).toBe(false);
    const r = await exportPerson(db, { ws: p.ws, personId: p.personId, signIn: FRESH });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const all = [...readZip(r.bytes).values()].join("\n");
    expect(all).toContain(ERASE.email);
    expect(all).toContain(ERASE.marker);
    expect(all).not.toContain("Tobias Wren");
    expect(other.personId).not.toBe(p.personId);
  });
});

describe("BP-23 audit rows are never rewritten (DB-97, D564)", () => {
  it("an erasure changes no audit row, appends person_erased, and the chain still verifies", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "Given an erasure Then no audit row is changed, `verifyAuditChain` still passes, and a scan of audit subject and detail finds no name, email, domain or body (DB-97, D564)"
    const r = await rig();
    const before = (await db!.query<{ seq: number; row_hash: string }>("select seq, row_hash from audit_log where ws = $1 order by seq", [r.p.ws])).rows;
    await r.complete();
    const after = (await db!.query<{ seq: number; row_hash: string; action: string }>("select seq, row_hash, action from audit_log where ws = $1 order by seq", [r.p.ws])).rows;
    expect(after.slice(0, before.length).map(({ seq, row_hash }) => ({ seq, row_hash }))).toEqual(before);
    expect(after.slice(before.length).map((x) => x.action)).toContain("person_erased");
    expect(await verifyAuditChain(db!.raw, r.p.ws)).toMatchObject({ valid: true, contiguous: true });
    const text = (await db!.query<{ t: string }>("select coalesce(subject, '') || ' ' || detail::text as t from audit_log")).rows.map((x) => x.t).join("\n");
    for (const needle of [ERASE.name, ERASE.email, ERASE.domain, ERASE.marker]) expect(text).not.toContain(needle);
  });

  it("the audit check refuses a writer that puts a name, email or body in an audit row, and passes on src/", () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "every audit writer is limited to opaque ids and salted hashes, never a name, email, domain or body (lint plus a scan test)"
    expect(scanAuditWriters({ root: ROOT, paths: [fixture("audit-with-email.ts")] }).ok).toBe(false);
    expect(scanAuditWriters({ root: ROOT }).violations).toEqual([]);
  });
});

describe("BP-23 a restore never brings an erased person back (DB-98)", () => {
  it("a backup from before the erasure is replayed on this device (keep store) and on another (Drive file)", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "Given a restore from a backup older than an erasure Then the erasure is replayed before anyone can use the data, from the keep store on this device and from the Drive file on another device (DB-98)"
    const r = await rig();
    const oldDump = await snapshot(db!);
    await r.complete();
    expect((await openKeepStore(r.keep).read()).erasures).toHaveLength(1);
    expect(await count(db!, "select 1 from erasure_log")).toBe(1);
    await db!.close();
    db = await reopen(oldDump);
    expect(await scanForPerson(db)).not.toEqual([]); // the old backup still holds them…
    await applyKeepOnOpen(db, { keep: r.keep, drive: null });
    expect(await scanForPerson(db)).toEqual([]); // …until the replay, which runs before any read
    await db.close();
    db = await reopen(oldDump);
    await applyKeepOnOpen(db, { keep: memoryBackend(), drive: r.drive.transport });
    expect(await scanForPerson(db)).toEqual([]);
  });

  it("erasure_log holds only a hashed identifier and is append-only", async () => {
    // @spec: docs/spec/DATA_MODEL.md "erasure_log | BP-23 (D560): hashed identifier, requested_at, completed_at; append-only"
    const r = await rig();
    await r.complete();
    const row = (await db!.query<Record<string, unknown>>("select * from erasure_log")).rows[0];
    expect(JSON.stringify(row)).not.toContain(ERASE.email);
    await expect(db!.raw.query("update erasure_log set completed_at = null")).rejects.toThrow();
    await expect(db!.raw.query("delete from erasure_log")).rejects.toThrow();
  });
});
