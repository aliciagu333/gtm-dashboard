// EM-65 re-test for BP-15 (home BP-12b): an approved reply built on a long thread keeps the footer
// and unsubscribe link in the plain-text part BEFORE any quoted history, and the message stays
// ≤60 KB with quoted history trimmed.
import { describe, expect, it } from "vitest";
import { buildReplyMessage } from "@/lib/replies/message";

const FOOTER = "Example Labs Inc., 100 Example Street, Springfield, EX 00000\nDon't want these emails? Reply STOP or unsubscribe: https://gtm-dashboard.pages.dev/u/TOKEN\nPrivacy: https://example.com/privacy";

describe("EM-65 reply footer before quoted text", () => {
  it("a 5-message thread with long quotes: footer first, ≤60 KB", () => {
    const thread = Array.from({ length: 5 }, (_, i) => ({ from: i % 2 ? "Avery" : "Dana", at: `2026-12-0${i + 1}T10:00:00Z`, body: `message ${i}\n${"quoted line ".repeat(2500)}` }));
    const out = buildReplyMessage({ draftBody: "Hi Dana,\n\nThursday at 2 works.\n\nAvery", footer: FOOTER, thread });
    const unsub = out.indexOf("https://gtm-dashboard.pages.dev/u/TOKEN");
    expect(unsub).toBeGreaterThan(-1);
    const firstQuote = out.indexOf("message ");
    if (firstQuote > -1) expect(unsub).toBeLessThan(firstQuote);
    expect(out.indexOf("Thursday at 2 works.")).toBeLessThan(unsub);
    expect(Buffer.byteLength(out, "utf8")).toBeLessThanOrEqual(60 * 1024);
  });
});
