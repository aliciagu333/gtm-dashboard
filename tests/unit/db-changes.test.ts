// BP-08 change notice (D400, UI-04): the action wrapper publishes one notice per committed write,
// naming tables and ids only; nothing is published when nothing commits.
import { describe, expect, it } from "vitest";
import { openMemoryDb } from "../support/db";
import { channelHub } from "../support/queue";
import { publishChanges, subscribeChanges, tablesWritten, CHANGE_CHANNEL } from "@/lib/db/changes";
import { runAction } from "@/lib/db/action";

describe("db:changed notice", () => {
  it("one notice per committed action, tables only, none on a refused or replayed action", async () => {
    const db = await openMemoryDb();
    try {
      const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
      const { FakeChannel } = channelHub();
      const other = new FakeChannel(CHANGE_CHANNEL);
      const got: unknown[] = [];
      other.onmessage = (e) => got.push(e.data);
      publishChanges.useChannel(new FakeChannel(CHANGE_CHANNEL));
      const ctx = { role: "owner" as const, ws, actorId: null };
      const spec = {
        name: "settings.set",
        idempotencyId: "n-1",
        run: async (tx: { query: (s: string) => Promise<unknown> }) => {
          await tx.query("insert into settings_local (name, value) values ('k', '\"secret body\"'::jsonb)");
          return null;
        },
      };
      expect((await runAction(db, ctx, spec)).ok).toBe(true);
      expect(got).toEqual([{ tables: ["settings_local"], ids: [] }]);
      expect(JSON.stringify(got)).not.toContain("secret body");
      await runAction(db, ctx, spec); // replay: no write, no notice
      await runAction(db, { ...ctx, role: "viewer" }, { ...spec, idempotencyId: "n-2" });
      expect(got).toHaveLength(1);
    } finally {
      publishChanges.useChannel(null);
      await db.close();
    }
  });

  it("subscribers get notices from another tab", () => {
    const { FakeChannel } = channelHub();
    const seen: string[][] = [];
    const stop = subscribeChanges((n) => seen.push(n.tables), { channel: new FakeChannel(CHANGE_CHANNEL) });
    new FakeChannel(CHANGE_CHANNEL).postMessage({ tables: ["review_actions"], ids: ["x"] });
    new FakeChannel(CHANGE_CHANNEL).postMessage({ nope: 1 });
    expect(seen).toEqual([["review_actions"]]);
    stop();
  });

  it("reads write targets from SQL", () => {
    expect(tablesWritten("insert into review_actions (a) values (1); update user_settings set x = 1; delete from jobs where 1=0")).toEqual(["review_actions", "user_settings", "jobs"]);
    expect(tablesWritten("select * from accounts")).toEqual([]);
  });
});
