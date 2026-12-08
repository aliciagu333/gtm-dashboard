// DB-110 re-test (BP-13b drill 2): a stale backup from another device never overwrites newer
// local data. Given local counter ahead of the newest backup (written by device B from an older
// version), When device A opens, Then auto-restore is refused and A is offered a comparison.
import { describe, it, expect, afterEach } from "vitest";
import { drillWorld, type DrillWorld } from "../support/drills";

const open: DrillWorld[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close();
});

describe("DB-110 (drills) an older backup from device B never overwrites device A", () => {
  it("A ahead of B's newest backup: no restore, data unchanged, comparison offered", async () => {
    const a = await drillWorld();
    open.push(a);
    await a.queue("dana@example.com", "db110:one");
    expect((await a.backupNow()).ok).toBe(true);
    const b = await a.secondDevice("phone");
    open.push(b);
    for (let i = 0; i < 3; i++) await a.queue("lee@example.com", `db110:a${i}`);
    expect((await b.backupNow()).ok).toBe(true);
    const sendsBefore = (await a.db.query("select id from sends order by id")).rows;

    const r = await a.openApp();
    expect(r.restored).toBe(false);
    expect(["ask", "keep_local"]).toContain(r.decision.action);
    expect((await a.db.query("select id from sends order by id")).rows).toEqual(sendsBefore);
    expect(r.comparison).not.toBeNull();
    expect(r.comparison!.backup.deviceId).toBe("phone");
  });
});
