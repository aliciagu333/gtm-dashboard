// D210: PGlite copies its whole file tree to IndexedDB after every statement outside a
// transaction, reads included (about 200 ms a read in WebKit). PgliteClient holds that copy for
// read-only statements only: every write, plain or in a transaction, still reaches the disk
// before the call returns (D352). A real in-memory PGlite stands in; its filesystem's flush is
// counted instead of writing IndexedDB (not available in Node).
import { afterEach, describe, it, expect, vi } from "vitest";
import { IdbFs, PGlite } from "@electric-sql/pglite";
import { PgliteClient, ReadSkippingIdbFs } from "@/lib/db/client";

async function setup() {
  const flushes = vi.spyOn(IdbFs.prototype, "syncToFs").mockResolvedValue(undefined);
  const pg = await PGlite.create();
  await pg.exec("create table t (id int primary key, v text); insert into t values (1, 'a');");
  (pg as unknown as { fs: unknown }).fs = new ReadSkippingIdbFs("d210-test");
  flushes.mockClear();
  return { client: new PgliteClient(pg), flushes };
}

afterEach(() => vi.restoreAllMocks());

describe("PgliteClient holds the IndexedDB flush for reads only (D210)", () => {
  it("a read-only statement does not flush", async () => {
    const { client, flushes } = await setup();
    expect((await client.query<{ v: string }>("select v from t where id = 1")).rows).toEqual([{ v: "a" }]);
    await client.query("show server_version");
    expect(flushes).not.toHaveBeenCalled();
  });

  it("a plain write flushes before it returns", async () => {
    const { client, flushes } = await setup();
    await client.query("update t set v = 'b' where id = 1");
    expect(flushes).toHaveBeenCalledTimes(1);
    await client.exec("insert into t values (2, 'c')");
    expect(flushes).toHaveBeenCalledTimes(2);
  });

  it("a transaction flushes once, after its COMMIT", async () => {
    const { client, flushes } = await setup();
    let during = -1;
    await client.transaction(async (tx) => {
      await tx.query("update t set v = 'x' where id = 1");
      during = flushes.mock.calls.length;
    });
    expect(during).toBe(0);
    expect(flushes).toHaveBeenCalledTimes(1);
  });

  it("a write started while a read runs still flushes", async () => {
    const { client, flushes } = await setup();
    await Promise.all([
      client.query("select pg_sleep(0.05)"),
      client.query("update t set v = 'y' where id = 1"),
      client.query("select v from t"),
    ]);
    expect(flushes).toHaveBeenCalledTimes(1);
    expect((await client.query<{ v: string }>("select v from t where id = 1")).rows[0].v).toBe("y");
  });

  it("the hold is released after a failed read", async () => {
    const { client, flushes } = await setup();
    await expect(client.query("select * from missing_table")).rejects.toThrow();
    await client.query("update t set v = 'z' where id = 1");
    expect(flushes).toHaveBeenCalledTimes(1);
  });
});
