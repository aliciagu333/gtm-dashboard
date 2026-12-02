// DB-108: a write is applied exactly once across a leader handover (idempotency key).
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb } from "../support/db";
import { writeOnce } from "../../src/lib/db/write";
import { Tab, MutexLock, LeaderChangedError } from "../../src/lib/db/tabs";
import type { Db } from "../../src/lib/db/open";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

async function countOp(d: Db, code: string): Promise<number> {
  const r = await d.query<{ n: number }>("select count(*)::int as n from diagnostics where code = $1", [code]);
  return r.rows[0].n;
}

describe("DB-108 exactly-once across leader handover", () => {
  it("skips a replay of the same idempotency id (crash after commit)", async () => {
    db = await openMemoryDb();
    const insert = async (tx: import("../../src/lib/db/client").PgClient) => {
      await tx.query("insert into diagnostics(code, context) values ('ack', '{}'::jsonb)");
    };
    const r1 = await writeOnce(db.raw, "k", insert);
    expect(r1.applied).toBe(true);
    const r2 = await writeOnce(db.raw, "k", insert); // replay after a lost ack
    expect(r2.applied).toBe(false);
    expect(await countOp(db, "ack")).toBe(1);
  });

  it("retries once when the leader closes mid-write (crash before commit) and applies exactly once", async () => {
    db = await openMemoryDb();
    const lock = new MutexLock();
    const tab = new Tab({ db, lock, name: "a" });
    let attempts = 0;
    const res = await tab.write("m", async (tx) => {
      attempts++;
      if (attempts === 1) throw new LeaderChangedError("leader gone");
      await tx.query("insert into diagnostics(code, context) values ('mid', '{}'::jsonb)");
    });
    expect(attempts).toBe(2);
    expect(res.applied).toBe(true);
    expect(await countOp(db, "mid")).toBe(1);
  });
});
