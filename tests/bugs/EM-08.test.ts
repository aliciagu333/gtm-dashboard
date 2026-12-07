// EM-08 (home BP-12b): CRLF everywhere and one blank CRLF line between headers and body; a
// strict parse gives back exactly the inputs.
import { describe, it, expect, afterEach } from "vitest";
import { at, FOUNDER, T0 } from "../support/sched";
import { buildFinalMessage, decodeTextPart } from "@/lib/send/message";
import { parseRfc822 } from "@/fakes/gmail";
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

describe("EM-08 CRLF and the blank line", () => {
  it("no bare LF or CR; headers and body parse back to the inputs", () => {
    const m = buildFinalMessage({ ...base, text: "Line one\nLine two\n\nLine four" });
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    expect(m.raw).not.toMatch(/[^\r]\n/);
    expect(m.raw).not.toMatch(/\r[^\n]/);
    expect(m.raw).toContain("\r\n\r\n");
    const parsed = parseRfc822(m.raw);
    expect(parsed.headers["subject"]).toBe(base.subject);
    expect(parsed.headers["to"]).toBe(base.to);
    expect(decodeTextPart(m.raw)).toContain("Line one\nLine two\n\nLine four");
  });
});
