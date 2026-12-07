// EM-11 (home BP-12b): a 30-step thread keeps References to at most 21 ids and the header
// block under 8 KB.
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

describe("EM-11 header limits", () => {
  it("30 earlier messages: References ≤ 21 ids, first and last kept, headers < 8 KB", () => {
    const refs = Array.from({ length: 30 }, (_, i) => `<thread-${i}.${"x".repeat(60)}@example.com>`);
    const m = buildFinalMessage({ ...base, inReplyTo: refs[29], references: refs });
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    const head = headOf(m.raw);
    const refLine = head.replace(/\r\n[ \t]+/g, " ").split("\r\n").find((l) => l.toLowerCase().startsWith("references:"))!;
    const ids = refLine.slice("references:".length).trim().split(/\s+/);
    expect(ids.length).toBeLessThanOrEqual(21);
    expect(ids[0]).toBe(refs[0]);
    expect(ids[ids.length - 1]).toBe(refs[29]);
    expect(Buffer.byteLength(head, "utf8")).toBeLessThan(8 * 1024);
  });
});
