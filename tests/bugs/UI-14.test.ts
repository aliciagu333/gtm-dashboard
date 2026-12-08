// UI-14 (BP-14): errors in click handlers and async code are caught and shown. Given the clipboard
// API rejects (or throws at once, or window.open throws), copy-and-open never throws: it returns a
// message for the live region. The screen half (visible and announced) is in
// tests/e2e/bp-14-linkedin.spec.ts.
import { describe, expect, it } from "vitest";
import { copyAndOpen } from "@/lib/linkedin/copy-open";
import { MESSAGE, PROFILE } from "../support/linkedin";

describe("UI-14 copy-and-open errors are caught and shown", () => {
  it("a rejecting, a synchronously throwing clipboard and a throwing window.open all resolve with a message", async () => {
    const rejecting = { writeText: () => Promise.reject(new DOMException("Document is not focused.", "NotAllowedError")) };
    const throwing = {
      writeText: (): Promise<void> => {
        throw new TypeError("clipboard unavailable");
      },
    };
    const openThrows = () => {
      throw new Error("blocked");
    };
    for (const [name, clipboard, open] of [
      ["rejects", rejecting, () => null],
      ["throws", throwing, () => null],
      ["open throws", { writeText: async () => {} }, openThrows],
    ] as const) {
      const out = await copyAndOpen({ text: MESSAGE, profileUrl: PROFILE, clipboard, open });
      expect({ name, hasMessage: out.message.length > 10 }).toEqual({ name, hasMessage: true });
      expect({ name, fallback: out.fallback.copyButton || out.fallback.openButton }).toEqual({ name, fallback: true });
    }
  });
});
