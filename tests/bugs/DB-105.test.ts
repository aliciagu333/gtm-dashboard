// DB-105: a QuotaExceededError on commit saves nothing partial and returns a plain message.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb } from "../support/db";
import { safeWrite } from "../../src/lib/db/write";
import { QuotaExceededError } from "../../src/lib/db/client";
import type { PgClient } from "../../src/lib/db/client";
import type { Db } from "../../src/lib/db/open";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

describe("DB-105 quota-exceeded on commit", () => {
  it("rolls back fully and returns a free-up-space message", async () => {
    db = await openMemoryDb();
    const real = db.raw;
    const quotaClient: PgClient = {
      query: (sql, params) => real.query(sql, params),
      exec: (sql) => real.exec(sql),
      close: () => real.close(),
      transaction: (fn) =>
        real.transaction(async (tx) => {
          await fn(tx);
          throw new QuotaExceededError("quota");
        }),
    };
    const outcome = await safeWrite(quotaClient, "big-import", async (tx) => {
      await tx.query("insert into settings_local(name, value) values ('big', '1'::jsonb)");
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.code).toBe("quota_exceeded");
      expect(outcome.message.toLowerCase()).toContain("free up space");
    }
    const n = await db.query<{ n: number }>("select count(*)::int as n from settings_local where name = 'big'");
    expect(n.rows[0].n).toBe(0);
  });
});
