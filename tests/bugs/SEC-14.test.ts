// SEC-14 (home BP-33, re-scoped by D662): the sign-off page is safe to open. Reading it, as a scanner or
// link preview would, writes nothing to Drive or the database; only the guest's button writes.
import { describe, expect, it } from "vitest";
import { openMemoryDb } from "../support/db";
import { createFakeSharedDrive } from "../support/shared-drive";
import { T0, count, ownerCtx, wsOf } from "../support/later";
import { createSignoffShare, openSignoff } from "@/lib/agency/signoff";

describe("SEC-14 opening the sign-off page is read-only", () => {
  it("ten opens by the guest and one by a stranger write nothing", async () => {
    const drive = createFakeSharedDrive({ nowMs: () => T0 });
    const db = await openMemoryDb();
    try {
      const ws = await wsOf(db);
      const r = await createSignoffShare(drive.as("o@acme.example"), db, ownerCtx(ws), { guestEmail: "g@acme.example", items: ["icp"], nowMs: T0 });
      const fileId = (r as { data: { fileId: string } }).data.fileId;
      const writes = () => drive.requests.filter((q) => ["update", "create", "delete", "trash", "share"].includes(q.op)).length;
      const audits = await count(db, "select * from audit_log");
      const w0 = writes();
      for (let i = 0; i < 10; i++) await openSignoff(drive.as("g@acme.example"), { fileId });
      await openSignoff(drive.as("scanner@else.example"), { fileId }).catch(() => undefined);
      expect(writes()).toBe(w0);
      expect(await count(db, "select * from audit_log")).toBe(audits);
      expect(await count(db, "select * from signoff_decisions")).toBe(0);
    } finally {
      await db.close();
    }
  });
});
