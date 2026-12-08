// DB-37 (BP-13): an opt-out recorded on device A is not lost when device B restores a backup made
// before it: B's canSend is blocked (restore hold) until the catch-up has merged the Drive
// suppression file, and then blocked because the address is suppressed.
import { describe, expect, it, afterEach } from "vitest";
import { createSuppressor } from "@/lib/suppression/suppress";
import { onRestored, finishRestoreCatchUp } from "@/lib/suppression/restore-hold";
import { canSend } from "../support/optout"; // D472: the gate with the ready world's deps
import { openMemoryDb, reopen, snapshot, type Db } from "../support/db";
import { memoryDrive } from "../support/backup";
import { HOUR, T0, seedReadyToSend } from "../support/optout";

const dbs: Db[] = [];
afterEach(async () => {
  for (const d of dbs.splice(0)) await d.close();
});

describe("DB-37 one suppression checked everywhere the founder can send", () => {
  it("device B restoring a pre-opt-out backup cannot send to the address", async () => {
    const a = await openMemoryDb();
    dbs.push(a);
    const drive = memoryDrive();
    const s = await seedReadyToSend(a);
    const backup = await snapshot(a);
    await createSuppressor(a, { drive: drive.transport }).suppress(s.ws, { email: s.email }, "unsubscribe_link");
    const b = await reopen(backup);
    dbs.push(b);
    await onRestored(b, { backupAtMs: T0 });
    const held = await canSend(b, { stepId: s.stepId, nowMs: T0 + HOUR });
    expect(held.ok).toBe(false);
    await finishRestoreCatchUp(b, s.ws, { searchReplies: async () => [], drive: drive.transport, nowMs: T0 + HOUR });
    const r = await canSend(b, { stepId: s.stepId, nowMs: T0 + HOUR });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("suppressed");
  });
});
