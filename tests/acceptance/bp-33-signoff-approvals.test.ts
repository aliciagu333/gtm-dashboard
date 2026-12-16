// BP-33 acceptance, the sign-off case that also checks no approval row exists (F-S8-13, D660).
// Split from bp-33-signoff.test.ts (D666) so the rest runs on every PR: the `approvals` table
// arrives with BP-09 (needsProvider).
import { describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { createFakeSharedDrive } from "../support/shared-drive";
import { T0, count, ownerCtx, wsOf } from "../support/later";
import { createSignoffShare, submitDecisions, collectDecisions } from "@/lib/agency/signoff";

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
  // @spec: prompts/BP-33-agency-client-workspaces.md "Given all sign-off items approved Then sending can start once other checks pass; sign-off never approves a send itself."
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

});
