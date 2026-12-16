// UI-40 re-test for BP-15 (home BP-07): the reply draft editor uses the shared IME-safe Enter
// guard, so a Japanese or Chinese founder confirming a conversion never submits a half-typed
// reply. The behaviour itself is BP-07's (src/lib/ui/ime.ts); the e2e spec drives the real
// editor with composition events.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { shouldSubmitOnEnter } from "@/lib/ui/ime";

describe("UI-40 IME composition in the reply editor", () => {
  it("the reply card's editor imports the shared guard", () => {
    const src = readFileSync(path.join(ROOT, "src", "components", "replies", "ReplyCard.tsx"), "utf8");
    expect(src).toMatch(/from ["']@\/lib\/ui\/ime["']/);
    expect(src).toContain("shouldSubmitOnEnter");
  });

  it("Enter during composition (or within 50 ms after) never submits", () => {
    expect(shouldSubmitOnEnter({ key: "Enter", isComposing: true, keyCode: 13, timeStamp: 1000 }, { lastCompositionEnd: null })).toBe(false);
    expect(shouldSubmitOnEnter({ key: "Enter", isComposing: false, keyCode: 229, timeStamp: 1000 }, { lastCompositionEnd: null })).toBe(false);
    expect(shouldSubmitOnEnter({ key: "Enter", isComposing: false, keyCode: 13, timeStamp: 1030 }, { lastCompositionEnd: 1000 })).toBe(false);
  });
});
