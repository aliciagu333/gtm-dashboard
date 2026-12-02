import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb } from "../support/db";
import { auditAppend, verifyAuditChain } from "../../src/lib/db/audit";
import type { Db } from "../../src/lib/db/open";

let open: Db | null = null;
afterEach(async () => {
  await open?.close();
  open = null;
});

describe("BP-01a audit log", () => {
  it("rejects UPDATE/DELETE on audit_log and verifies a 200-append chain with no fork", async () => {
    // @spec: prompts/BP-01a-browser-database.md "the hash chain verifies with no fork"
    open = await openMemoryDb();
    const workspaces = ["w1", "w2", "w3"];
    for (let i = 0; i < 200; i++) {
      const ws = workspaces[i % 3];
      await auditAppend(open.raw, {
        ws,
        actorKind: "user",
        actorId: "founder",
        action: "test.append",
        subject: `item-${i}`,
        detail: { i },
      });
    }
    let total = 0;
    for (const ws of workspaces) {
      const chain = await verifyAuditChain(open.raw, ws);
      expect(chain.valid).toBe(true);
      expect(chain.contiguous).toBe(true);
      total += chain.count;
    }
    expect(total).toBe(200);

    // The log is append-only: UPDATE and DELETE are rejected by a trigger.
    await expect(open.raw.query("update audit_log set subject = 'x' where ws = 'w1'")).rejects.toThrow();
    await expect(open.raw.query("delete from audit_log where ws = 'w1'")).rejects.toThrow();
  });

  it("raises app_meta.change_counter by exactly one per write transaction", async () => {
    // @spec: prompts/BP-01a-browser-database.md "app_meta.change_counter rises by exactly one"
    open = await openMemoryDb();
    const before = await open.changeCounter();
    await open.safeWrite("counter-op", async (tx) => {
      await tx.query("insert into settings_local(name, value) values ('x', '1'::jsonb)");
    });
    const after = await open.changeCounter();
    expect(after).toBe(before + 1);
  });
});
