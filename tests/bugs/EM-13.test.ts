// EM-13 (BP-07; BP-12b builds the final message): every message has a text/plain part made from
// the same source as the draft, and any MIME boundary never occurs in the content.
import { describe, expect, it } from "vitest";
import { draftToRawMessage } from "@/lib/drafts/message";
import { decodeRaw } from "../support/mime";

describe("EM-13 text/plain part from the same source", () => {
  it("the decoded plain part equals the draft text and the boundary is not in it", () => {
    const text = "Hi Dana,\n\nA line with --boundary-like text ==\n\nBest,\nAvery\n\n—\nExample Labs Inc.";
    const m = decodeRaw(
      draftToRawMessage({
        fromName: "Avery Founder",
        fromAddress: "avery@example-labs.example.com",
        to: "dana@brightwell.example.com",
        subject: "support onboarding",
        text,
        messageId: "<gtm.t2@example-labs.example.com>",
        gtmId: "t2",
        dateMs: Date.parse("2026-12-10T17:00:00Z"),
      }),
    );
    expect(m.textPart.replace(/\r\n/g, "\n").trim()).toBe(text.trim());
    if (m.boundary) expect(m.textPart).not.toContain(m.boundary);
  });
});
