// EM-65 (home BP-12b, also BP-07, BP-15): clients clip long emails; the footer and opt-out must
// sit before any quoted text and the message stays under 60 KB.
import { describe, it, expect, afterEach } from "vitest";
import { at, FOUNDER, T0 } from "../support/sched";
import { buildFinalMessage } from "@/lib/send/message";
import { OPT_OUT_LINE } from "@/lib/compliance/optout";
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

describe("EM-65 footer before the quote, under 60 KB", () => {
  it("a 5-message thread with quotes", () => {
    let quoted = "";
    for (let i = 5; i >= 1; i--) quoted = `On day ${i}, someone wrote:\n` + (quoted + "Earlier message " + i + " " + "lorem ".repeat(200)).split("\n").map((l) => "> " + l).join("\n") + "\n";
    const m = buildFinalMessage({ ...base, quoted });
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    expect(m.bytes).toBeLessThanOrEqual(60 * 1024);
    const text = m.raw;
    expect(text.indexOf(OPT_OUT_LINE)).toBeGreaterThan(-1);
    expect(text.indexOf(OPT_OUT_LINE)).toBeLessThan(text.indexOf("> "));
    expect(text.toLowerCase().indexOf("unsubscribe")).toBeLessThan(text.indexOf("> "));
  });
});
