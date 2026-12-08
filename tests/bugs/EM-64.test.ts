// EM-64 (home BP-12b): a Message-ID is never reused for a different email, and a resend of an
// unclear email reuses its own Message-ID (so the Sent-folder check stays exact).
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, type GateWorld } from "../support/sched";
import { ownerCtx, idem } from "../support/outreach";
import { sendStep, decideUnknownSend } from "@/lib/send/dispatch";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("EM-64 Message-ID reuse", () => {
  it("send_unknown, then Send again: Gmail gets the same Message-ID", async () => {
    w = await zoneWorld("America/Los_Angeles");
    w.rig.fake.failNext("messages.send", { kind: "throw" });
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ result: "send_unknown" });
    const row = (await w.rig.db.query<{ id: string; m: string }>("select id, message_id as m from sends where step_id = $1", [w.o.steps[0].id])).rows[0];
    const r = await decideUnknownSend(w.rig.db, await ownerCtx(w.rig.db), { sendId: row.id, choice: "send_again" }, w.deps());
    expect(r.ok).toBe(true);
    await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps());
    const sent = w.rig.fake.messages.filter((m) => m.labelIds.includes("SENT"));
    expect(sent.length).toBe(1);
    expect(sent[0].headers["message-id"]).toBe(row.m);
  });
});
