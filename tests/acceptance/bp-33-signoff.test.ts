// BP-33 acceptance: sign-off without a server (F-S8-13, D660). One Drive file shared with the guest's
// Google account; opening changes nothing; a decision counts only if the guest wrote it, before expiry,
// in the strict schema; sign-off never approves a send and nothing is approved on silence.
//
// Seams (D664), @/lib/agency/signoff:
//   createSignoffShare(drive, db, ctx, { guestEmail, items, nowMs }) -> { ok, data: { fileId, expiresAtMs, shareId } };
//   openSignoff(drive, { fileId }) -> { items, expired }  (read only)
//   submitDecisions(drive, { fileId, decisions })          (the guest's button)
//   collectDecisions(db, drive, { fileId, nowMs }) -> { accepted, ignored: { reason }[] }
//   revokeSignoff / extendSignoff(db, drive, ctx, { shareId, nowMs }); recordOnBehalf(db, ctx, { shareId, decisions, nowMs }); SIGNOFF_TTL_MS
import { describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { createFakeSharedDrive } from "../support/shared-drive";
import { T0, DAY, count, ownerCtx, wsOf } from "../support/later";
import { createSignoffShare, openSignoff, submitDecisions, collectDecisions, revokeSignoff, extendSignoff, recordOnBehalf, SIGNOFF_TTL_MS } from "@/lib/agency/signoff";

const OWNER = "founder@acme.example";
const GUEST = "cfo@acme.example";
const ITEMS = ["icp", "account_sample", "message_angles"] as const;
const all = (verdict: "approve" | "reject") => ITEMS.map((item) => ({ item, verdict, note: `${verdict} ${item}` }));

async function setup(now: { t: number }) {
  const drive = createFakeSharedDrive({ nowMs: () => now.t });
  const db: Db = await openMemoryDb();
  const ws = await wsOf(db);
  await db.query("update workspaces set agency_managed = true where id = $1", [ws]);
  const r = await createSignoffShare(drive.as(OWNER), db, ownerCtx(ws), { guestEmail: GUEST, items: [...ITEMS], nowMs: now.t });
  expect(r.ok).toBe(true);
  return { drive, db, ws, share: (r as { data: { fileId: string; expiresAtMs: number; shareId: string } }).data };
}

describe("sign-off (F-S8-13, D660)", () => {
  // @spec: prompts/BP-33-agency-client-workspaces.md "Given the sign-off page opened without pressing a button Then nothing changes; Given an expired or revoked share Then access is refused; Given no response by any deadline Then nothing is approved (F-S8-13)."
  it("opening changes nothing; silence approves nothing; expired or revoked access is refused", async () => {
    const now = { t: T0 };
    const { drive, db, ws, share } = await setup(now);
    try {
      expect(SIGNOFF_TTL_MS).toBe(30 * DAY);
      expect(share.expiresAtMs).toBe(T0 + 30 * DAY);
      const writes = () => drive.requests.filter((r) => ["update", "create", "delete", "trash", "share"].includes(r.op)).length;
      const w0 = writes();
      const view = await openSignoff(drive.as(GUEST), { fileId: share.fileId });
      expect(view.items.map((i: { item: string }) => i.item)).toEqual([...ITEMS]);
      expect(writes()).toBe(w0);
      now.t = T0 + 40 * DAY;
      await collectDecisions(db, drive.as(OWNER), { fileId: share.fileId, nowMs: now.t });
      expect(await count(db, "select * from signoff_decisions")).toBe(0);
      expect((await db.query<{ s: string | null }>("select signoff_logged_at as s from workspaces where id = $1", [ws])).rows[0].s).toBeNull();
      expect((await openSignoff(drive.as(GUEST), { fileId: share.fileId })).expired).toBe(true);
      now.t = T0 + DAY;
      expect((await revokeSignoff(db, drive.as(OWNER), ownerCtx(ws), { shareId: share.shareId, nowMs: now.t })).ok).toBe(true);
      await expect(openSignoff(drive.as(GUEST), { fileId: share.fileId })).rejects.toMatchObject({ status: 404 });
    } finally {
      await db.close();
    }
  });

  // @spec: prompts/BP-33-agency-client-workspaces.md "Given all sign-off items approved Then sending can start once other checks pass; sign-off never approves a send itself (F-S8-13)."
  it("all items approved logs sign-off; no sequence becomes approved; a partial then reject leaves it unlogged", async () => {
    const now = { t: T0 };
    const { drive, db, ws, share } = await setup(now);
    try {
      await submitDecisions(drive.as(GUEST), { fileId: share.fileId, decisions: [{ item: "icp", verdict: "approve", note: "ok" }] });
      await collectDecisions(db, drive.as(OWNER), { fileId: share.fileId, nowMs: (now.t += 1000) });
      expect((await db.query<{ s: string | null }>("select signoff_logged_at as s from workspaces where id = $1", [ws])).rows[0].s).toBeNull();
      await submitDecisions(drive.as(GUEST), { fileId: share.fileId, decisions: all("approve") });
      await collectDecisions(db, drive.as(OWNER), { fileId: share.fileId, nowMs: (now.t += 1000) });
      expect((await db.query<{ s: string | null }>("select signoff_logged_at as s from workspaces where id = $1", [ws])).rows[0].s).not.toBeNull();
      expect(await count(db, "select * from signoff_decisions where recorded_by = 'guest'")).toBeGreaterThanOrEqual(3);
      expect(await count(db, "select * from approvals")).toBe(0);
      expect(await count(db, "select * from audit_log where action like 'signoff.%'")).toBeGreaterThanOrEqual(1);
    } finally {
      await db.close();
    }
  });

  // @spec: prompts/BP-33-agency-client-workspaces.md "Given a sign-off decision written by a Google account other than the invited guest, or after expiry, Then it is ignored and logged (F-S8-13, D660)."
  it("a decision written by another account, after expiry, or off-schema is ignored and logged; notes are text", async () => {
    const now = { t: T0 };
    const { drive, db, share } = await setup(now);
    try {
      await drive.as(OWNER).updateFile(share.fileId, JSON.stringify({ decisions: all("approve") }));
      const r1 = await collectDecisions(db, drive.as(OWNER), { fileId: share.fileId, nowMs: (now.t += 1000) });
      expect(r1.ignored.map((x: { reason: string }) => x.reason)).toContain("not_guest");
      await submitDecisions(drive.as(GUEST), { fileId: share.fileId, decisions: [{ item: "icp", verdict: "approve", note: "x".repeat(501) }] });
      const r2 = await collectDecisions(db, drive.as(OWNER), { fileId: share.fileId, nowMs: (now.t += 1000) });
      expect(r2.ignored.map((x: { reason: string }) => x.reason)).toContain("schema");
      now.t = T0 + 31 * DAY;
      await submitDecisions(drive.as(GUEST), { fileId: share.fileId, decisions: all("approve") }).catch(() => undefined);
      const r3 = await collectDecisions(db, drive.as(OWNER), { fileId: share.fileId, nowMs: now.t });
      expect(r3.accepted).toEqual([]);
      expect(await count(db, "select * from signoff_decisions")).toBe(0);
      expect(await count(db, "select * from audit_log where action like 'signoff.ignored%'")).toBeGreaterThanOrEqual(2);
    } finally {
      await db.close();
    }
  });

  // @spec: prompts/BP-33-agency-client-workspaces.md "expiry 30 days with revoke and extend (Drive permission expiry or removal); the workspace can't send before a logged sign-off; no approval on silence. Guests without a Google account: the Owner records the guest's decisions with their own sign-in, marked \"recorded by {Owner}\"."
  it("extend adds 30 days; the Owner can record decisions for a guest without a Google account, marked as theirs", async () => {
    const now = { t: T0 };
    const { drive, db, share, ws } = await setup(now);
    try {
      const ext = await extendSignoff(db, drive.as(OWNER), ownerCtx(ws), { shareId: share.shareId, nowMs: T0 + 10 * DAY });
      expect((ext as { data: { expiresAtMs: number } }).data.expiresAtMs).toBe(T0 + 40 * DAY);
      expect((await recordOnBehalf(db, ownerCtx(ws), { shareId: share.shareId, decisions: all("approve"), nowMs: T0 + 11 * DAY })).ok).toBe(true);
      expect(await count(db, "select * from signoff_decisions where recorded_by = 'owner_on_behalf'")).toBe(3);
    } finally {
      await db.close();
    }
  });
});
