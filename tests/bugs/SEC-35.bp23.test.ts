// SEC-35 re-test at BP-23: an export and a per-person erasure are security events: each writes an
// audit row and raises an in-app notification for the signed-in founder through BP-09's channel,
// with no body.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { memoryBackend } from "../../src/lib/ai/keystore";
import { DAY, T0, ERASE, FRESH, count, memorySink, namedDrive, seedPersonEverywhere } from "../support/data-rights";
import { exportWorkspace } from "@/lib/rights/export";
import { logDsr, completeDsr } from "@/lib/rights/dsr";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("SEC-35 (BP-23) export and erasure are audited and alerted", () => {
  it("each leaves an audit row and an in-app notification without a body", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md SEC-35 "Audit events (wrapper denials, Google and Gmail connect and disconnect, scope loss, export, restore, send-lock move, workspace deletion)"
    db = await openMemoryDb();
    const p = await seedPersonEverywhere(db);
    const n0 = await count(db, "select 1 from notifications_outbox where channel = 'in_app'");
    await exportWorkspace(db, { ws: p.ws, signIn: FRESH, mode: "stream", sink: memorySink() });
    expect(await count(db, "select 1 from audit_log where action like 'export%'")).toBe(1);
    expect(await count(db, "select 1 from notifications_outbox where channel = 'in_app'")).toBe(n0 + 1);
    const ctx = { role: "owner" as const, ws: p.ws, actorId: null };
    const logged = await logDsr(db, ctx, { personId: p.personId, type: "delete", idempotencyId: "sec35-log", nowMs: T0 });
    const requestId = (logged.ok && logged.data ? logged.data.id : "") as string;
    const drive = namedDrive();
    const backup = { takeAndVerify: async () => ({ verified: true, fileId: drive.put("backup-fresh.gtmb", "fresh") }) };
    await completeDsr(db, ctx, { requestId, signIn: FRESH, drive: drive.transport, keep: memoryBackend(), backup, idempotencyId: "sec35-run", nowMs: T0 + DAY });
    expect(await count(db, "select 1 from audit_log where action = 'person_erased'")).toBe(1);
    expect(await count(db, "select 1 from notifications_outbox where channel = 'in_app'")).toBeGreaterThanOrEqual(n0 + 2);
    const payloads = (await db.query<{ p: string }>("select payload::text as p from notifications_outbox")).rows.map((r) => r.p).join("\n");
    for (const needle of [ERASE.name, ERASE.email, ERASE.marker]) expect(payloads).not.toContain(needle);
  });
});
