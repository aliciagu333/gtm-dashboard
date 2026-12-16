// DB-80 (home BP-32, re-scoped by D650): an invite is one Drive permission plus one pending membership
// keyed by the normalised email; only the invited Google account can accept it.
import { describe, expect, it } from "vitest";
import { openMemoryDb } from "../support/db";
import { ownerCtx, wsOf, count, T0 } from "../support/later";
import { inviteMember, acceptInvite } from "@/lib/shared/invites";

describe("DB-80 invites", () => {
  it("a second press finds the same invite; a different account cannot accept it", async () => {
    const db = await openMemoryDb();
    try {
      const ws = await wsOf(db);
      const a = await inviteMember(db, ownerCtx(ws), { email: "A@x.example", role: "member", driveCreatedTimeMs: T0 });
      const b = await inviteMember(db, ownerCtx(ws), { email: " a@X.example", role: "member", driveCreatedTimeMs: T0 });
      expect(a.ok).toBe(true);
      expect(b).toMatchObject({ ok: false });
      expect(await count(db, "select * from memberships where invite_email = 'a@x.example'")).toBe(1);
      const id = (a as { data: { inviteId: string } }).data.inviteId;
      expect((await acceptInvite(db, { inviteId: id, signedInEmail: "b@y.example", nowMs: T0 + 1 })).ok).toBe(false);
      expect(await count(db, "select * from memberships where invite_email = 'a@x.example' and status = 'pending'")).toBe(1);
    } finally {
      await db.close();
    }
  });
});
