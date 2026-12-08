// BP-13 acceptance (tests-first, tests-ahead draft): suppressions survive every restore (DB-101
// re-test, DB-37). Every suppression is also appended at once to an add-only file in Drive's
// appDataFolder; after any restore `settings_local.restore_hold` is set and can_send() refuses
// until a Gmail SEARCH for replies since the backup's time has finished and the Drive file is
// merged (D470). The restore drills themselves are BP-13b.
//
// Module API these tests fix:
//   @/lib/suppression/suppress      createSuppressor(db, { drive }) — also appends to the Drive file
//   @/lib/suppression/drive-file    append(drive, entry), readEntries(drive) -> entry[], mergeOnRestore(db, drive) -> { merged: number }
//                                   entry = { email_hash: string | null; domain_hash: string | null; reason; at_ms: number } (hashes only)
//   @/lib/suppression/restore-hold  onRestored(db, { backupAtMs }) (called by BP-01b's restore path on every restore, auto or chosen)
//                                   restoreHoldActive(db) -> boolean
//                                   finishRestoreCatchUp(db, ws, { searchReplies, drive, nowMs }) -> { reapplied: number; merged: number; cleared: boolean }
//                                     searchReplies({ afterMs }) -> Promise<{ personEmail, subject, text, receivedAtMs }[]>  (a Gmail search, never history ids)
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, reopen, snapshot, type Db } from "../support/db";
import { memoryDrive } from "../support/backup";
import { HOUR, T0, seedPerson, seedReadyToSend } from "../support/optout";
import { createSuppressor } from "@/lib/suppression/suppress";
import { createSuppressionChecker } from "@/lib/suppression/check";
import { readEntries, mergeOnRestore } from "@/lib/suppression/drive-file";
import { onRestored, restoreHoldActive, finishRestoreCatchUp } from "@/lib/suppression/restore-hold";
import { canSend } from "../support/optout"; // D472: the gate with the ready world's deps

const open: Db[] = [];
afterEach(async () => {
  for (const d of open.splice(0)) await d.close();
});
const track = (d: Db) => (open.push(d), d);

async function backupThenOptOuts() {
  const a = track(await openMemoryDb());
  const drive = memoryDrive();
  const s = await seedReadyToSend(a, "dana@brightwell.example.com");
  const manual = await seedPerson(a, { email: "lee@harbor.example", name: "Lee Park" });
  const backup = await snapshot(a); // the newest Drive backup, taken at T0
  // After the backup: Dana replies STOP (only in Gmail) and the Owner adds Lee by hand on the list screen.
  await createSuppressor(a, { drive: drive.transport }).suppress(manual.ws, { email: manual.email }, "dnc_manual");
  const b = track(await reopen(backup));
  await onRestored(b, { backupAtMs: T0 });
  return { b, drive, s, manual };
}

describe("BP-13 opt-outs survive a restore (DB-101 re-test, DB-37)", () => {
  // @spec: prompts/BP-13-optout-suppression-health.md "Given a restore (any restore) Then `restore_hold` is set and can_send() refuses until the Gmail search and the Drive suppression merge have finished (DB-101)."
  it("after a restore the hold is set and canSend refuses with restore_hold", async () => {
    const { b, s } = await backupThenOptOuts();
    expect(await restoreHoldActive(b)).toBe(true);
    const row = await b.query<{ value: unknown }>("select value from settings_local where name = 'restore_hold'");
    expect(row.rows.length).toBe(1);
    const r = await canSend(b, { stepId: s.stepId, nowMs: T0 + HOUR });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("restore_hold");
      expect(r.reason).toMatch(/Checking for replies since your backup/);
    }
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "Given an opt-out made after the newest Drive backup When that backup is restored Then sending stays blocked until a Gmail search for replies since the backup's time (a search, not history ids, which may have expired) has finished and re-applied the opt-out, and manual suppressions are merged from the Drive suppression file (DB-101 re-test)."
  it("the catch-up searches Gmail since the backup time, re-applies the STOP, merges the manual entry, then clears the hold", async () => {
    const { b, drive, s, manual } = await backupThenOptOuts();
    const asked: number[] = [];
    const out = await finishRestoreCatchUp(b, s.ws, {
      searchReplies: async ({ afterMs }: { afterMs: number }) => {
        asked.push(afterMs);
        return [{ personEmail: s.email, subject: "Re: support onboarding", text: "STOP", receivedAtMs: T0 + HOUR / 2 }];
      },
      drive: drive.transport,
      nowMs: T0 + HOUR,
    });
    expect(asked).toEqual([T0]);
    expect(out).toMatchObject({ reapplied: 1, merged: 1, cleared: true });
    const c = createSuppressionChecker(b);
    expect(await c.isSuppressed(s.ws, { email: s.email })).toBe(true);
    expect(await c.isSuppressed(s.ws, { email: manual.email })).toBe(true);
    expect(await restoreHoldActive(b)).toBe(false);
    const r = await canSend(b, { stepId: s.stepId, nowMs: T0 + HOUR });
    expect(r.ok).toBe(false); // Dana is suppressed now
    if (!r.ok) expect(r.code).toBe("suppressed");
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "cleared only when the Gmail search since the backup's time has finished and the Drive suppression file is merged"
  it("the hold stays if the Gmail search fails, or if the Drive file cannot be read", async () => {
    const { b, drive, s } = await backupThenOptOuts();
    await expect(
      finishRestoreCatchUp(b, s.ws, { searchReplies: async () => { throw new Error("offline"); }, drive: drive.transport, nowMs: T0 + HOUR }),
    ).resolves.toMatchObject({ cleared: false });
    expect(await restoreHoldActive(b)).toBe(true);
    const broken = () => ({ error: { code: 503, message: "backend error" } });
    await expect(finishRestoreCatchUp(b, s.ws, { searchReplies: async () => [], drive: broken, nowMs: T0 + HOUR })).resolves.toMatchObject({ cleared: false });
    expect(await restoreHoldActive(b)).toBe(true);
  });
});

describe("BP-13 the Drive suppression file is add-only and holds hashes only", () => {
  // @spec: prompts/BP-13-optout-suppression-health.md "every suppression (from replies, the mailto link, the manual path, LinkedIn \"They replied\" or typed in) is also appended at once to a small add-only suppression file in Drive's appDataFolder"
  it("each suppress() appends one entry at once; entries carry hashes, never the raw address", async () => {
    const d = track(await openMemoryDb());
    const drive = memoryDrive();
    const sup = createSuppressor(d, { drive: drive.transport });
    const p = await seedPerson(d);
    await sup.suppress(p.ws, { email: p.email }, "reply_opt_out");
    await sup.suppress(p.ws, { domain: "harbor.example" }, "dnc_manual");
    const entries = await readEntries(drive.transport);
    expect(entries.length).toBe(2);
    for (const e of entries) expect(e.email_hash ?? e.domain_hash).toBeTruthy();
    const dec = new TextDecoder();
    for (const bytes of drive.files.values()) {
      const text = dec.decode(bytes);
      expect(text).not.toContain(p.email);
      expect(text).not.toContain("harbor.example");
    }
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "merged into the database on every restore and every open"
  it("merging is idempotent: merging twice on open adds nothing the second time", async () => {
    const d = track(await openMemoryDb());
    const drive = memoryDrive();
    const p = await seedPerson(d);
    const before = await snapshot(d);
    await createSuppressor(d, { drive: drive.transport }).suppress(p.ws, { email: p.email }, "reply_opt_out");
    expect((await mergeOnRestore(d, drive.transport)).merged).toBe(0); // already present
    const restored = track(await reopen(before)); // same founder, same pepper (D169)
    expect((await mergeOnRestore(restored, drive.transport)).merged).toBe(1);
    expect((await mergeOnRestore(restored, drive.transport)).merged).toBe(0);
    expect(await createSuppressionChecker(restored).isSuppressed(p.ws, { email: p.email })).toBe(true);
  });
});
