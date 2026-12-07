// EM-09 (BP-07; BP-12b builds the final message): accented subjects and display names with commas
// or quotes survive encoding. The draft's message preview goes through one MIME builder with
// plain UTF-8 strings; raw header lines are ASCII and at most 78 characters.
import { describe, expect, it } from "vitest";
import { draftToRawMessage } from "@/lib/drafts/message";
import { decodeRaw } from "../support/mime";

describe("EM-09 non-ASCII subjects and names round-trip", () => {
  it("subject 'Café ✅ für Zoë, Inc.' and a quoted display name decode back equal", () => {
    const raw = draftToRawMessage({
      fromName: 'Zoë "Z" Müller, CEO',
      fromAddress: "zoe@example-labs.example.com",
      to: "dana@brightwell.example.com",
      subject: "Café ✅ für Zoë, Inc.",
      text: "Hi Dana,\n\nShort note.\n\nBest,\nZoë",
      messageId: "<gtm.t1@example-labs.example.com>",
      gtmId: "t1",
      dateMs: Date.parse("2026-12-10T17:00:00Z"),
    });
    const m = decodeRaw(raw);
    expect(m.subject).toBe("Café ✅ für Zoë, Inc.");
    expect(m.fromName).toBe('Zoë "Z" Müller, CEO');
    for (const line of m.headerLines) {
      expect(line).toMatch(/^[\x20-\x7e\t]*$/);
      expect(line.length).toBeLessThanOrEqual(78);
    }
  });
});
