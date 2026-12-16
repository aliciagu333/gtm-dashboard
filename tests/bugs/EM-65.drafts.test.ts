// EM-65 re-test for BP-07 (home BP-12b): the footer is in the plain-text part and comes before
// any quoted history, so trimming quotes can never drop it.
import { describe, expect, it } from "vitest";
import { composeBodyWithFooter } from "@/lib/drafts/message";
import { renderFooter } from "@/lib/compliance/footer";
import { LEGAL, SENDER } from "../support/drafting";

describe("EM-65 footer before quoted text", () => {
  it("places the footer and unsubscribe link before the quoted thread", () => {
    const quoted = Array.from({ length: 5 }, (_, i) => `> message ${i}\n> ${"quoted line ".repeat(40)}`).join("\n");
    const out = composeBodyWithFooter({ body: "Hi Dana,\n\nFollowing my note.\n\nBest,\nAvery", footer: renderFooter(LEGAL, SENDER), quoted });
    expect(out.indexOf(SENDER.unsubscribeUrl)).toBeGreaterThan(-1);
    expect(out.indexOf(SENDER.unsubscribeUrl)).toBeLessThan(out.indexOf("> message 0"));
    expect(Buffer.byteLength(out, "utf8")).toBeLessThanOrEqual(60 * 1024);
  });
});
