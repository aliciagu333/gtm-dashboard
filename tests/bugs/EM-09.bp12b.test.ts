// EM-09 re-test for BP-12b (home BP-07): the final message encodes a non-ASCII subject and
// display name once (RFC 2047), with ASCII header lines of at most 78 characters.
//   @/lib/send/message  decodeMimeHeader(value) -> string
import { describe, it, expect, afterEach } from "vitest";
import { at, FOUNDER, T0 } from "../support/sched";
import { buildFinalMessage, decodeMimeHeader } from "@/lib/send/message";
const base = {
  from: FOUNDER,
  to: "dana@example.com",
  subject: "Quick question about onboarding at Acme",
  text: "Hi Dana, saw your onboarding docs. Worth a call?",
  messageId: "<m1.gtm@example.com>",
  gtmId: "send-1",
  dateMs: T0,
};

describe("EM-09 RFC 2047 in the final message", () => {
  it("\"Café ✅ für Zoë, Inc.\" round-trips and the raw header lines are ASCII ≤ 78", () => {
    const subject = "Café ✅ für Zoë, Inc.";
    const m = buildFinalMessage({ ...base, subject, fromName: "Zoë Müller" });
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    const head = m.raw.slice(0, m.raw.indexOf("\r\n\r\n"));
    for (const line of head.split("\r\n")) {
      expect(line).toMatch(/^[\x20-\x7e\t]*$/);
      expect(line.length).toBeLessThanOrEqual(78);
    }
    const subj = head.replace(/\r\n[ \t]+/g, " ").split("\r\n").find((l) => l.startsWith("Subject:"))!;
    expect(decodeMimeHeader(subj.slice("Subject:".length).trim())).toBe(subject);
  });
});
