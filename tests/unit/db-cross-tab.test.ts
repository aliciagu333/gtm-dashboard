// D498: each tab holds its own PGlite, and any query flushes that tab's whole copy to IndexedDB,
// so a tab opened before another tab's write must reopen the database before its next query
// (otherwise an opt-out saved in the other tab is put back). Two in-memory PGlite instances stand
// in for "this tab's old copy" and "the database as the other tab left it".
import { describe, it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { PgliteClient, type TabChannel } from "@/lib/db/client";

function channel() {
  const sent: unknown[] = [];
  const ch: TabChannel = { postMessage: (m) => sent.push(m), onmessage: null };
  return { ch, sent, deliver: () => ch.onmessage?.({ data: { type: "db-changed" } }) };
}

async function db(status: string) {
  const pg = await PGlite.create();
  await pg.exec(`create table steps (id int primary key, status text); insert into steps values (1, '${status}');`);
  return pg;
}

describe("PgliteClient cross-tab reopen (D498)", () => {
  it("a tab told another tab wrote reopens before its next query and never reads its old copy", async () => {
    const old = await db("approved");
    const newer = await db("cancelled");
    let reopened = 0;
    const client = new PgliteClient(old);
    const c = channel();
    client.watchOtherTabs(c.ch, async () => {
      reopened++;
      return newer;
    });
    expect((await client.query<{ status: string }>("select status from steps")).rows[0].status).toBe("approved");
    expect(reopened).toBe(0);
    c.deliver();
    const [a, b] = await Promise.all([
      client.query<{ status: string }>("select status from steps"),
      client.query<{ status: string }>("select status from steps"),
    ]);
    expect([a.rows[0].status, b.rows[0].status]).toEqual(["cancelled", "cancelled"]);
    expect(reopened).toBe(1);
    await old.close();
    await newer.close();
  });

  it("tells other tabs after a committed write, not after a read or a read-only transaction", async () => {
    const pg = await db("approved");
    const client = new PgliteClient(pg);
    const c = channel();
    client.watchOtherTabs(c.ch, async () => pg);
    await client.query("select 1");
    await client.transaction((tx) => tx.query("select status from steps"));
    expect(c.sent).toEqual([]);
    await client.transaction((tx) => tx.query("update steps set status = 'cancelled' where id = 1"));
    expect(c.sent).toHaveLength(1);
    await client.query("update steps set status = 'approved' where id = 1");
    expect(c.sent).toHaveLength(2);
    await expect(client.transaction(async (tx) => {
      await tx.query("update steps set status = 'x' where id = 1");
      throw new Error("rolled back");
    })).rejects.toThrow("rolled back");
    expect(c.sent).toHaveLength(2);
    await pg.close();
  });

  it("a failed reopen leaves the tab stale, so the next query tries again", async () => {
    const pg = await db("approved");
    const newer = await db("cancelled");
    let fail = true;
    const client = new PgliteClient(pg);
    const c = channel();
    client.watchOtherTabs(c.ch, async () => {
      if (fail) throw new Error("storage busy");
      return newer;
    });
    c.deliver();
    await expect(client.query("select status from steps")).rejects.toThrow("storage busy");
    fail = false;
    expect((await client.query<{ status: string }>("select status from steps")).rows[0].status).toBe("cancelled");
    await pg.close();
    await newer.close();
  });
});
