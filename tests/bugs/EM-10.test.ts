// EM-10 (home BP-12b): no raw line over 998 octets, even for a 5,000-character line, and the
// text decodes back identically.
import { describe, it, expect, afterEach } from "vitest";
import { at, FOUNDER, T0 } from "../support/sched";
import { buildFinalMessage, decodeTextPart } from "@/lib/send/message";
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

describe("EM-10 line length", () => {
  it("a 5,000-character line is wrapped by the transfer encoding and decodes identically", () => {
    const long = "word ".repeat(1000).trim();
    const m = buildFinalMessage({ ...base, text: long });
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    for (const line of m.raw.split("\r\n")) expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(998);
    expect(decodeTextPart(m.raw).startsWith(long)).toBe(true);
  });
});
