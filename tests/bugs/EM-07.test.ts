// EM-07 (home BP-12b): the raw message goes to Gmail as base64url, never base64: bytes that
// encode to "+" and "/" round-trip and the fake accepts them.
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
const headOf = (raw: string) => raw.slice(0, raw.indexOf("\r\n\r\n"));

describe("EM-07 base64url", () => {
  it("text that encodes to + and / in base64 is sent as base64url and decodes identically", () => {
    const m = buildFinalMessage({ ...base, text: "Pricing >>> ??? ~~~ ÿÿÿ ü>? is it worth a call?" });
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    expect(m.encoded).toMatch(/^[A-Za-z0-9_-]+=*$/);
    expect(Buffer.from(m.encoded, "base64url").toString("utf8")).toBe(m.raw);
  });
});
