// DB-101 re-test (home BP-13b): given a backup at T0 and 3 unsubscribes after T0, when restored and
// replayed, all 3 are suppressed and sending stayed blocked (restore hold) until the replay finished.
import { describe, expect, it, afterEach } from "vitest";
import { onRestored, restoreHoldActive, finishRestoreCatchUp } from "@/lib/suppression/restore-hold";
import { createSuppressionChecker } from "@/lib/suppression/check";
import { openMemoryDb, reopen, snapshot, type Db } from "../support/db";
import { memoryDrive } from "../support/backup";
import { HOUR, T0, seedPerson } from "../support/optout";

const dbs: Db[] = [];
afterEach(async () => {
  for (const d of dbs.splice(0)) await d.close();
});

describe("DB-101 opt-outs after the backup survive the restore (BP-13 re-test)", () => {
  it("3 unsubscribes after T0 are all suppressed after the replay; the hold was on until then", async () => {
    const a = await openMemoryDb();
    dbs.push(a);
    const people = [
      await seedPerson(a, { email: "a@one.example", name: "Ana One" }),
      await seedPerson(a, { email: "b@two.example", name: "Ben Two" }),
      await seedPerson(a, { email: "c@three.example", name: "Cy Three" }),
    ];
    const b = await reopen(await snapshot(a));
    dbs.push(b);
    await onRestored(b, { backupAtMs: T0 });
    expect(await restoreHoldActive(b)).toBe(true);
    const replies = people.map((p, i) => ({ personEmail: p.email, subject: "Re: hello", text: "unsubscribe", receivedAtMs: T0 + (i + 1) * HOUR }));
    const out = await finishRestoreCatchUp(b, people[0].ws, { searchReplies: async () => replies, drive: memoryDrive().transport, nowMs: T0 + 5 * HOUR });
    expect(out.reapplied).toBe(3);
    expect(await restoreHoldActive(b)).toBe(false);
    const c = createSuppressionChecker(b);
    for (const p of people) expect(await c.isSuppressed(p.ws, { email: p.email })).toBe(true);
  });
});
