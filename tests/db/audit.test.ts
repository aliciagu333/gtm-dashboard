// Database rung: the audit hash chain is append-only, gapless and verifiable.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb } from "../support/db";
import { auditAppend, verifyAuditChain } from "../../src/lib/db/audit";

test("200 appends across three workspaces verify with contiguous seq", async () => {
  const db = await openMemoryDb();
  try {
    const wss = ["a", "b", "c"];
    for (let i = 0; i < 201; i++) {
      await auditAppend(db.raw, { ws: wss[i % 3], actorKind: "user", action: "e", subject: `n${i}` });
    }
    for (const ws of wss) {
      const chain = await verifyAuditChain(db.raw, ws);
      assert.equal(chain.valid, true);
      assert.equal(chain.contiguous, true);
    }
    const total = await db.raw.query<{ n: number }>(
      "select count(*)::int as n from audit_log where ws in ('a','b','c')",
    );
    assert.equal(total.rows[0].n, 201);
  } finally {
    await db.close();
  }
});

test("UPDATE and DELETE on audit_log are rejected", async () => {
  const db = await openMemoryDb();
  try {
    await auditAppend(db.raw, { ws: "z", actorKind: "user", action: "e" });
    await assert.rejects(() => db.raw.query("update audit_log set subject = 'x' where ws = 'z'"));
    await assert.rejects(() => db.raw.query("delete from audit_log where ws = 'z'"));
  } finally {
    await db.close();
  }
});

test("a tampered head fails verification", async () => {
  const db = await openMemoryDb();
  try {
    await auditAppend(db.raw, { ws: "t", actorKind: "user", action: "e" });
    await auditAppend(db.raw, { ws: "t", actorKind: "user", action: "e2" });
    const good = await verifyAuditChain(db.raw, "t");
    assert.equal(good.valid, true);
    // audit_log itself is immutable; tamper with the head pointer instead.
    await db.raw.query("update audit_heads set head_hash = 'bogus' where ws = 't'");
    const bad = await verifyAuditChain(db.raw, "t");
    assert.equal(bad.valid, false);
  } finally {
    await db.close();
  }
});
