// Database rung (BP-13b): the post-restore hold is a real, durable database fact. A restore
// that is still waiting for its Gmail search keeps settings_local.restore_hold set across a tab
// close and reopen (a crash mid-recovery never silently re-enables sending), and the restored
// outbox keeps send_key unique, so replaying recovery can never create a second email row.
import { test } from "node:test";
import assert from "node:assert/strict";
import { drillWorld, DAY } from "../support/drills";

test("restore_hold set by a restore survives a tab close mid-recovery", async () => {
  const w = await drillWorld();
  try {
    await w.replyCheck();
    await w.queue("dana@example.com", "dbr:one");
    assert.equal((await w.backupNow()).ok, true);
    w.advance(DAY);
    await w.wipe();
    w.rig.fake.failNext("messages.list", { status: 503 }, 5);
    const r = await w.openApp();
    assert.equal(r.restored, true);
    assert.equal(await w.restoreHold(), true);
    await w.crashTo(await w.snapshot());
    assert.equal(await w.restoreHold(), true);
  } finally {
    await w.close();
  }
});

test("a restored outbox still refuses a second row for the same send_key", async () => {
  const w = await drillWorld();
  try {
    await w.replyCheck();
    const q = await w.queue("dana@example.com", "dbr:key");
    assert.equal((await w.backupNow()).ok, true);
    await w.wipe();
    await w.openApp();
    const again = await w.queue("dana@example.com", "dbr:key");
    assert.equal(again.sendId, q.sendId);
    const n = await w.db.query<{ n: number }>("select count(*)::int as n from sends where send_key = 'dbr:key'");
    assert.equal(n.rows[0].n, 1);
    await assert.rejects(
      w.db.query("insert into sends (workspace_id, mailbox_id, kind, status, send_key, message_id, recipient) select workspace_id, mailbox_id, kind, 'queued', send_key, '<dup@x>', recipient from sends where send_key = 'dbr:key'"),
    );
  } finally {
    await w.close();
  }
});
