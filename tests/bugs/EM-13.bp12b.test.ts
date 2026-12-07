// EM-13 re-test for BP-12b (home BP-07): the final message always has a text/plain part, and a
// multipart boundary never occurs inside the content.
import { describe, it, expect, afterEach } from "vitest";
import { at, FOUNDER, T0 } from "../support/sched";
import { buildFinalMessage } from "@/lib/send/message";
const base = {
  from: FOUNDER,
  to: "dana@example.com",
  subject: "Quick question about onboarding at Acme",
  text: "Hi Dana, saw your onboarding docs. Worth a call?",
  messageId: "<m1.gtm@example.com>",
  gtmId: "send-1",
  dateMs: T0,
};

describe("EM-13 text part and boundary", () => {
  it("text/plain is present; any boundary is absent from the text", () => {
    const text = "--boundary-like ----=_Part_0 lines in the body";
    const m = buildFinalMessage({ ...base, text });
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    expect(m.raw.toLowerCase()).toContain("content-type: text/plain");
    const b = /boundary="?([^";\r\n]+)"?/i.exec(m.raw)?.[1];
    if (b) expect(text.includes(b)).toBe(false);
  });
});
