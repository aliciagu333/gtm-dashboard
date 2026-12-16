// DB-97: an erasure request vs the append-only, hash-chained audit log. erase_person (through a
// completed delete request) removes the person from every table, the run log and every Drive
// backup; audit rows are never rewritten (opaque ids only, D564) and the chain still verifies;
// sending to them stays blocked.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { memoryBackend } from "../../src/lib/ai/keystore";
import { verifyAuditChain } from "../../src/lib/db/audit";
import { DAY, T0, ERASE, FRESH, namedDrive, scanForPerson, seedPersonEverywhere } from "../support/data-rights";
import { logDsr, completeDsr } from "@/lib/rights/dsr";
import { createSuppressionChecker } from "@/lib/suppression/check";
import { canSend } from "@/lib/send/can-send";
import { OPERATOR_ON, BACKUP_OK, DEVICE, lease, session } from "../support/gate";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("DB-97 erase_person leaves nothing but the suppression hash", () => {
  it("0 matches in every text column, the run log and every backup; the chain verifies; sending stays blocked", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md DB-97 "Given a person with data in every table and in backups, When erase_person runs, Then a scan of all text columns, the run log and every backup finds 0 matches, the audit chain still verifies, and canSend still blocks."
    db = await openMemoryDb();
    const p = await seedPersonEverywhere(db);
    const drive = namedDrive();
    const oldId = drive.put("backup-old.gtmb", `dump with ${ERASE.email} and ${ERASE.name}`);
    await db.query("insert into backups (backup_id, change_counter, device_id, checksum, drive_file_id, verified_at) values ('b-old', 1, 'dev-1', 'c', $1, now())", [oldId]);
    const ctx = { role: "owner" as const, ws: p.ws, actorId: null };
    const logged = await logDsr(db, ctx, { personId: p.personId, type: "delete", idempotencyId: "db97-log", nowMs: T0 });
    const requestId = (logged.ok && logged.data ? logged.data.id : "") as string;
    const backup = { takeAndVerify: async () => ({ verified: true, fileId: drive.put("backup-fresh.gtmb", "fresh") }) };
    const res = await completeDsr(db, ctx, { requestId, signIn: FRESH, drive: drive.transport, keep: memoryBackend(), backup, idempotencyId: "db97-run", nowMs: T0 + DAY });
    expect(res.ok).toBe(true);
    expect(await scanForPerson(db)).toEqual([]);
    for (const n of drive.names()) for (const needle of [ERASE.email, ERASE.name]) expect(drive.text(n), n).not.toContain(needle);
    expect(await verifyAuditChain(db.raw, p.ws)).toMatchObject({ valid: true, contiguous: true });
    expect(await createSuppressionChecker(db).isSuppressed(p.ws, { email: ERASE.email })).toBe(true);
    // canSend takes the running app's deps (BP-12a); a passing device and operator, so only the data blocks (D567).
    const now = T0 + DAY;
    const deps = { operator: OPERATOR_ON(now), deviceId: DEVICE, lease: lease(DEVICE, now), session: session(now), token: null, backup: BACKUP_OK, zone: "UTC", signedInEmail: "founder@example.com", nowMs: now };
    for (const stepId of p.stepIds) expect((await canSend(db, { stepId }, deps)).ok).toBe(false);
  });

  it("the audit chain's no-update trigger still rejects a rewrite", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md DB-97 "Audit writers hold only opaque ids and salted hashes, so the chain is never rewritten (D564)"
    db = await openMemoryDb();
    // A row-level trigger only fires on a row: append one first, so the update has something to rewrite (D568).
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    await db.raw.query("select audit_append($1, 'system', null, 'db97.probe', null, '{}'::jsonb)", [ws]);
    expect((await db.query<{ n: number }>("select count(*)::int as n from audit_log")).rows[0].n).toBeGreaterThan(0);
    await expect(db.raw.query("update audit_log set subject = 'x'")).rejects.toThrow();
  });
});
