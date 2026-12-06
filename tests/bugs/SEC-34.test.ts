// SEC-34: structured, masked logging only. A run-log entry with an email, a token and a
// CRLF-laden subject is stored masked and on a single line (no log-injection, CWE-117).
import { describe, expect, it } from "vitest";
import { maskLogEntry } from "@/lib/ai/log";

describe("SEC-34 log entries are masked and single-line", () => {
  it("masks an email and token and strips CRLF forging", () => {
    const entry = maskLogEntry({
      code: "reply_captured",
      context: { subject: "hi\r\nFAKE 2026-01-01 forged line", from: "jane@acme.com", token: "ya29.SECRET" },
    });
    const line = JSON.stringify(entry);
    expect(line).not.toContain("\r");
    expect(line).not.toContain("\n");
    expect(line).not.toContain("jane@acme.com");
    expect(line).not.toContain("ya29.SECRET");
  });
});
