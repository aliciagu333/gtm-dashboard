// EM-59 re-test (home BP-12b): a message whose text part has lost the footer never sends:
// canSend refuses it (code footer_missing), even after an opt-out-free, otherwise ready setup.
import { describe, expect, it, afterEach } from "vitest";
import { canSend } from "@/lib/send/can-send";
import { openMemoryDb, type Db } from "../support/db";
import { T0, seedReadyToSend } from "../support/optout";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("EM-59 footer missing blocks the send (BP-13 re-test)", () => {
  it("the ready step passes; with its body's footer stripped it is refused with footer_missing", async () => {
    const d = (db = await openMemoryDb());
    const s = await seedReadyToSend(d);
    expect(await canSend(d, { stepId: s.stepId, nowMs: T0 })).toEqual({ ok: true });
    await d.query("set session_replication_role = replica");
    await d.query("update message_bodies set body = 'Hi Dana,\n\nOne question.\n\nAvery' where step_id = $1", [s.stepId]);
    await d.query("set session_replication_role = origin");
    const r = await canSend(d, { stepId: s.stepId, nowMs: T0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("footer_missing");
  });
});
