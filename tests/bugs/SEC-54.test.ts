// SEC-54: Reply watcher abandoned: the app shows when it last ran, warns after 30 minutes of silence, and sending never depends on it.
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, count, ALLOWLIST, TEST_RECIPIENT, ZONE, MIN, FOUNDER, type MailRig } from "../support/mail";
import { watcherStatus, readWatcher, heartbeatLabelName, WATCHER_SILENT_MS } from "../../src/lib/mail/watcher";
import { getMailbox } from "../../src/lib/mail/mailbox";

let rig: MailRig | null = null;
afterEach(async () => {
  await rig?.db.close();
  rig = null;
});

describe("SEC-54 the Reply watcher heartbeat", () => {
  it("no heartbeat for 31 minutes warns; a fresh one shows when it last ran", async () => {
    rig = await mailRig();
    expect(watcherStatus(null, rig.clock.now).state).toBe("not_set_up");
    rig.fake.addLabel(heartbeatLabelName(rig.clock.now - 31 * MIN), { hidden: true });
    const w = await readWatcher(rig.db, rig.mailboxId, rig.gmail, { nowMs: rig.clock.now });
    expect(watcherStatus(w.lastRunMs, rig.clock.now).state).toBe("silent");
    expect((await getMailbox(rig.db, rig.mailboxId))?.watcherLastRunAtMs).toBe(w.lastRunMs);
    expect(WATCHER_SILENT_MS).toBe(30 * MIN);
    // The script renames the heartbeat label each run.
    rig.fake.renameLabel(heartbeatLabelName(rig.clock.now - 31 * MIN), heartbeatLabelName(rig.clock.now - MIN));
    const fresh = await readWatcher(rig.db, rig.mailboxId, rig.gmail, { nowMs: rig.clock.now });
    const st = watcherStatus(fresh.lastRunMs, rig.clock.now);
    expect(st.state).toBe("running");
    expect(st.words).toMatch(/last ran/i);
    expect(await count(rig.db, "select count(*)::int as n from mailboxes")).toBe(1);
  });
});
