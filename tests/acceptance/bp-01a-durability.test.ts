import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, snapshot, reopen } from "../support/db";
import { safeWrite } from "../../src/lib/db/write";
import { QuotaExceededError } from "../../src/lib/db/client";
import type { PgClient } from "../../src/lib/db/client";
import type { Db } from "../../src/lib/db/open";

let open: Db | null = null;
let reloaded: Db | null = null;
afterEach(async () => {
  await open?.close();
  await reloaded?.close();
  open = null;
  reloaded = null;
});

describe("BP-01a durability", () => {
  it("keeps a committed write across a reload, and leaves no partial rows after a crash before commit", async () => {
    // @spec: prompts/BP-01a-browser-database.md "no partial rows exist"
    open = await openMemoryDb();
    await open.safeWrite("seed-note", async (tx) => {
      await tx.query("insert into settings_local(name, value) values ('note', '\"kept\"'::jsonb)");
    });

    // Reload: dump and reopen a fresh instance from the bytes. The data is still there.
    const dump = await snapshot(open);
    reloaded = await reopen(dump);
    const after = await reloaded.query<{ value: string }>(
      "select value::text as value from settings_local where name = 'note'",
    );
    expect(after.rows[0].value).toBe('"kept"');

    // Crash before commit: a transaction that throws rolls back entirely — no partial rows.
    await expect(
      reloaded.raw.transaction(async (tx) => {
        await tx.query("insert into settings_local(name, value) values ('partial', '1'::jsonb)");
        throw new Error("crash before commit");
      }),
    ).rejects.toThrow();
    const partial = await reloaded.query<{ n: number }>(
      "select count(*)::int as n from settings_local where name = 'partial'",
    );
    expect(partial.rows[0].n).toBe(0);
  });

  it("saves nothing and returns a plain quota message when commit hits QuotaExceededError", async () => {
    // @spec: prompts/BP-01a-browser-database.md "a plain message with how to free space"
    open = await openMemoryDb();
    const real = open.raw;
    // A client whose commit fails with QuotaExceededError after the work runs (models the
    // IndexedDB flush failing): the real transaction rolls back, so nothing is persisted.
    const quotaClient: PgClient = {
      query: (sql, params) => real.query(sql, params),
      exec: (sql) => real.exec(sql),
      close: () => real.close(),
      transaction: (fn) =>
        real.transaction(async (tx) => {
          await fn(tx);
          throw new QuotaExceededError("quota exceeded on commit");
        }),
    };

    const outcome = await safeWrite(quotaClient, "import-1", async (tx) => {
      await tx.query("insert into settings_local(name, value) values ('import', '1'::jsonb)");
    });
    expect(outcome.ok).toBe(false);
    if (outcome.ok === false) {
      expect(outcome.code).toBe("quota_exceeded");
      expect(outcome.message.toLowerCase()).toContain("free up space");
    }
    const rows = await open.query<{ n: number }>(
      "select count(*)::int as n from settings_local where name = 'import'",
    );
    expect(rows.rows[0].n).toBe(0);
  });
});
