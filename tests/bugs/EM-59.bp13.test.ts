// EM-59 re-test (home BP-12b): a message whose text part has lost the footer never sends:
// canSend refuses it (code footer_missing), even after an opt-out-free, otherwise ready setup.
import { describe, expect, it, afterEach } from "vitest";
import { canSend } from "../support/optout"; // D472: the gate with the ready world's deps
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
    // D472: the footer is composed at send time from the legal identity (BP-12b buildStepMessage), and an
    // edited body already fails the approval hash first; the footer goes missing when its identity does.
    await d.query("delete from legal_identity where workspace_id = $1", [s.ws]);
    await d.query("set session_replication_role = origin");
    const r = await canSend(d, { stepId: s.stepId, nowMs: T0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("footer_missing");
  });
});
