// EM-48 (BP-13): match a bounce to its send on our returned Message-ID first, then
// Original-Recipient, then Final-Recipient, then X-Failed-Recipients; unmatched → ops card.
import { describe, expect, it } from "vitest";
import { parseBounce, matchBounce } from "@/lib/bounces/classify";
import { dsn, legacyBounce } from "../support/optout";

const sends = [
  { id: "s1", messageId: "<bp13-a@lane-labs.example>", to: "jo@acme.example" },
  { id: "s2", messageId: "<bp13-b@lane-labs.example>", to: "kim@acme.example" },
];

describe("EM-48 DSN matched to its send", () => {
  it("our Message-ID wins over a Final-Recipient that differs from the original address", () => {
    const p = parseBounce(dsn({ messageId: "<bp13-b@lane-labs.example>", to: "forwarded@elsewhere.example", status: "5.1.1" }));
    expect(p.originalMessageId).toBe("<bp13-b@lane-labs.example>");
    expect(matchBounce(p, sends)).toEqual({ sendId: "s2", by: "message_id" });
  });
  it("a non-RFC 3464 bounce with only X-Failed-Recipients still matches", () => {
    const p = parseBounce(legacyBounce({ to: "jo@acme.example" }));
    expect(p.failedRecipients).toEqual(["jo@acme.example"]);
    expect(matchBounce(p, sends)).toEqual({ sendId: "s1", by: "x_failed_recipients" });
  });
  it("Original-Recipient is used before Final-Recipient when the Message-ID is missing", () => {
    const raw = dsn({ messageId: "<not-ours@else.example>", to: "kim@acme.example", status: "5.1.1" }).replace(/Final-Recipient: rfc822;kim@acme.example/, "Final-Recipient: rfc822;jo@acme.example");
    expect(matchBounce(parseBounce(raw), sends)).toEqual({ sendId: "s2", by: "original_recipient" });
  });
  it("nothing matches: sendId null (the reader cards it, never drops it)", () => {
    expect(matchBounce(parseBounce(legacyBounce({ to: "nobody@x.example" })), sends)).toEqual({ sendId: null, by: null });
  });
});
