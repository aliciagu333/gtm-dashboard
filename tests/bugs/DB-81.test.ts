// DB-81 (home BP-32): exactly one Owner, counting pending seats; a hand-off is one transaction.
import { describe, expect, it } from "vitest";
import { openMemoryDb } from "../support/db";
import { ownerCtx, wsOf, count, T0 } from "../support/later";
import { chooseApprover } from "@/lib/shared/setup";

describe("DB-81 exactly one Owner", () => {
  it("concurrent 'someone else approves' calls leave one Owner seat; a second owner row is refused by the database", async () => {
    const db = await openMemoryDb();
    try {
      const ws = await wsOf(db);
      await Promise.all([1, 2, 3].map((i) => chooseApprover(db, ownerCtx(ws), { choice: "someone_else", email: `boss${i}@acme.example`, nowMs: T0 })));
      expect(await count(db, "select * from memberships where role = 'owner' and status <> 'removed'")).toBe(1);
      await expect(db.query("insert into memberships (workspace_id, role, status) values ($1, 'owner', 'pending')", [ws])).rejects.toThrow();
    } finally {
      await db.close();
    }
  });
});
