// D273 acceptance (Tier 1: restore). The "newer work here" question is asked only when another
// device really has something else, and an answered question is not asked again.
import { afterEach, describe, expect, it } from "vitest";
import { drillWorld, type DrillWorld } from "../support/drills";
import { keepThisDevice } from "../../src/lib/recovery/launch";

const open: DrillWorld[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close();
});

describe("the comparison question (D273, DB-110)", () => {
  // @spec: prompts/BP-01b-google-signin-drive-backup.md "or the local database is an ancestor of the newest verified backup"
  it("this device's own newest backup plus work saved since then is no conflict", async () => {
    const a = await drillWorld();
    open.push(a);
    await a.queue("dana@example.com", "own:one");
    expect((await a.backupNow()).ok).toBe(true);
    await a.queue("lee@example.com", "own:two");
    const r = await a.openApp();
    expect(r.restored).toBe(false);
    expect(r.comparison).toBeNull();
    expect((await a.db.query("select id from sends")).rows).toHaveLength(2);
  });

  // @spec: prompts/BP-01b-google-signin-drive-backup.md "or the local database is an ancestor of the newest verified backup"
  it("keeping this device's work makes it the newest version, so the question is not asked again", async () => {
    const a = await drillWorld();
    open.push(a);
    await a.queue("dana@example.com", "keep:one");
    expect((await a.backupNow()).ok).toBe(true);
    const b = await a.secondDevice("phone");
    open.push(b);
    for (let i = 0; i < 3; i++) await b.queue("sam@example.com", `keep:b${i}`);
    expect((await b.backupNow()).ok).toBe(true);
    await a.queue("lee@example.com", "keep:two");
    const asked = await a.openApp();
    expect(asked.restored).toBe(false);
    expect(asked.comparison).not.toBeNull();

    await keepThisDevice(a.db, asked.comparison!.backup.changeCounter, a.clock.now);
    expect((await a.backupNow()).ok).toBe(true);
    const again = await a.openApp();
    expect(again.restored).toBe(false);
    expect(again.comparison).toBeNull();
    expect((await a.db.query("select id from sends")).rows).toHaveLength(2);
    // The other device's version is still in Drive, to pick under "Restore a version".
    expect(a.drive.backupFiles().length).toBeGreaterThanOrEqual(3);
  });

  // @spec: prompts/BP-01b-google-signin-drive-backup.md "manual \"Restore a version\" list"
  it("an older version the founder picked stays: the next open does not put the newest one back", async () => {
    const a = await drillWorld();
    open.push(a);
    await a.queue("dana@example.com", "pick:one");
    const older = await a.backupNow();
    expect(older.ok).toBe(true);
    await a.queue("lee@example.com", "pick:two");
    expect((await a.backupNow()).ok).toBe(true);
    const id = (await a.db.query<{ backup_id: string }>("select backup_id from backups where status = 'verified' order by change_counter limit 1")).rows[0].backup_id;

    const before = await a.db.changeCounter();
    expect((await a.restoreVersion(id)).restored).toBe(true);
    expect((await a.db.query("select id from sends")).rows).toHaveLength(1);
    // Newer than every backup in Drive, whether or not the reply check wrote anything after the restore.
    const newest = await a.db.query<{ n: string }>("select value as n from app_meta where name = 'change_counter'");
    expect(Number(newest.rows[0].n)).toBeGreaterThan(before);
    const next = await a.openApp();
    expect(next.restored).toBe(false);
    expect(next.comparison).toBeNull();
    expect((await a.db.query("select id from sends")).rows).toHaveLength(1);
    expect((await a.backupNow()).ok).toBe(true);
    expect((await a.openApp()).comparison).toBeNull();
  });
});
