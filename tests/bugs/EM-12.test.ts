// EM-12 (home BP-12b): a message too big for the JSON send path is refused before any Gmail
// call, with a clear reason.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, at, FOUNDER, T0, type GateWorld } from "../support/sched";
import { buildFinalMessage } from "@/lib/send/message";
import { sendStep } from "@/lib/send/dispatch";
const base = {
  from: FOUNDER,
  to: "dana@example.com",
  subject: "Quick question about onboarding at Acme",
  text: "Hi Dana, saw your onboarding docs. Worth a call?",
  messageId: "<m1.gtm@example.com>",
  gtmId: "send-1",
  dateMs: T0,
};
const headOf = (raw: string) => raw.slice(0, raw.indexOf("\r\n\r\n"));

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("EM-12 size limit", () => {
  it("a 6 MB message: TOO_LARGE, plain words, no Gmail call", async () => {
    const m = buildFinalMessage({ ...base, text: "a".repeat(6 * 1024 * 1024) });
    expect(m).toMatchObject({ ok: false, code: "TOO_LARGE" });
    if (!m.ok) expect(m.message.length).toBeGreaterThan(10);
    // Approved as it is (so the content hash matches): only the size can stop it.
    w = await zoneWorld("America/Los_Angeles", null, { steps: [{ channel: "email", dayOffset: 0, body: "a".repeat(6 * 1024 * 1024) }] });
    const r = await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps());
    expect(r.result).not.toBe("sent");
    expect(w.rig.fake.callCount("messages.send")).toBe(0);
  });
});
