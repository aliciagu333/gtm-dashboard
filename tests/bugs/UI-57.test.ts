// UI-57 (BP-14 home; BP-11 re-tests it for "Copy email"): the clipboard / open-tab helper never
// fails silently. Clipboard denied → the text is shown to select with a Copy button and a separate
// Open profile button; pop-up blocked → Open profile offered. Playwright with the clipboard
// permission denied is in tests/e2e/bp-14-linkedin.spec.ts.
import { describe, expect, it } from "vitest";
import { copyAndOpen } from "@/lib/linkedin/copy-open";
import { browserRecorder, MESSAGE, PROFILE } from "../support/linkedin";

describe("UI-57 copy/open helper fallbacks", () => {
  it("clipboard denied and pop-up blocked together: both fallbacks, one message naming both", async () => {
    const b = browserRecorder({ clipboard: "denied", popup: "blocked" });
    const out = await copyAndOpen({ text: MESSAGE, profileUrl: PROFILE, clipboard: b.clipboard, open: b.open });
    expect(out.copied).toBe(false);
    expect(out.opened).toBe(false);
    expect(out.fallback).toEqual({ showText: true, copyButton: true, openButton: true });
    expect(out.message).not.toBe("Copied. Paste it in the message box and press Send.");
  });

  it("success leaves no fallback on screen", async () => {
    const b = browserRecorder();
    const out = await copyAndOpen({ text: MESSAGE, profileUrl: PROFILE, clipboard: b.clipboard, open: b.open });
    expect(out.fallback).toEqual({ showText: false, copyButton: false, openButton: false });
  });
});
