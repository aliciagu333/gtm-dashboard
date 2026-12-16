// SEC-45: export and delete need the Owner and a Google sign-in click within the last 5 minutes;
// BP-01b keeps no sign-in time, so BP-23 adds recentSignIn (time kept in memory only).
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { memoryBackend } from "../../src/lib/ai/keystore";
import { FRESH, STALE, T0, count, memorySink, namedDrive, seedPersonEverywhere, signedInAgo } from "../support/data-rights";
import { recentSignIn } from "@/lib/auth/step-up";
import { exportWorkspace } from "@/lib/rights/export";
import { deleteWorkspace } from "@/lib/rights/delete-workspace";
import { logDsr, completeDsr } from "@/lib/rights/dsr";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("SEC-45 step-up and ownership for export and delete", () => {
  it("the window is 5 minutes, inclusive", () => {
    // @spec: docs/spec/BUG_PREVENTION.md SEC-45 "Owner only plus a Google sign-in click within the last 5 minutes"
    expect(recentSignIn(signedInAgo(5 * 60_000))).toBe(true);
    expect(recentSignIn(signedInAgo(5 * 60_000 + 1))).toBe(false);
    expect(recentSignIn(signedInAgo(-60_000))).toBe(false); // a time in the future is not trusted
  });

  it("with a sign-in older than 5 minutes, export, deletion and a request completion do nothing", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md SEC-45 "Given a sign-in older than 5 min, When export or delete is pressed, Then it asks for the click and does nothing until then"
    db = await openMemoryDb();
    const p = await seedPersonEverywhere(db);
    const sink = memorySink();
    expect(await exportWorkspace(db, { ws: p.ws, signIn: STALE, mode: "stream", sink })).toMatchObject({ ok: false, code: "needs_sign_in" });
    expect(sink.chunks).toEqual([]);
    const drive = namedDrive();
    drive.put("backup-1.gtmb", "x");
    let dropped = false;
    const name = (await db.query<{ name: string }>("select name from workspaces where id = $1", [p.ws])).rows[0].name;
    const del = await deleteWorkspace({
      db,
      ws: p.ws,
      typedName: name,
      signIn: STALE,
      drive: drive.transport,
      keep: memoryBackend(),
      closeOtherTabs: async () => {},
      dropDatabase: async () => void (dropped = true),
      signOut: async () => {},
    });
    expect(del).toMatchObject({ ok: false, code: "needs_sign_in" });
    expect(dropped).toBe(false);
    expect(drive.names()).toEqual(["backup-1.gtmb"]);
    const ctx = { role: "owner" as const, ws: p.ws, actorId: null };
    const logged = await logDsr(db, ctx, { personId: p.personId, type: "delete", idempotencyId: "sec45-log", nowMs: T0 });
    const requestId = (logged.ok && logged.data ? logged.data.id : "") as string;
    const backup = { takeAndVerify: async () => ({ verified: true, fileId: "x" }) };
    const run = await completeDsr(db, ctx, { requestId, signIn: STALE, drive: drive.transport, keep: memoryBackend(), backup, idempotencyId: "sec45-run", nowMs: T0 });
    expect(run.ok).toBe(false);
    expect(await count(db, "select 1 from people where id = $1", [p.personId])).toBe(1);
  });

  it("a non-Owner cannot log or complete a request, even with a fresh sign-in", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md SEC-45 "Owner only plus a Google sign-in click within the last 5 minutes; audited"
    db = await openMemoryDb();
    const p = await seedPersonEverywhere(db);
    for (const role of ["admin", "member", "viewer"] as const) {
      const r = await logDsr(db, { role, ws: p.ws, actorId: null }, { personId: p.personId, type: "delete", idempotencyId: `sec45-${role}`, nowMs: T0 });
      expect(r).toMatchObject({ ok: false, code: "forbidden" });
    }
    const ctx = { role: "owner" as const, ws: p.ws, actorId: null };
    const logged = await logDsr(db, ctx, { personId: p.personId, type: "delete", idempotencyId: "sec45-owner", nowMs: T0 });
    const requestId = (logged.ok && logged.data ? logged.data.id : "") as string;
    const backup = { takeAndVerify: async () => ({ verified: true, fileId: "x" }) };
    const r = await completeDsr(db, { role: "member", ws: p.ws, actorId: null }, { requestId, signIn: FRESH, drive: namedDrive().transport, keep: memoryBackend(), backup, idempotencyId: "sec45-m", nowMs: T0 });
    expect(r).toMatchObject({ ok: false, code: "forbidden" });
    expect(await count(db, "select 1 from people where id = $1", [p.personId])).toBe(1);
  });
});
