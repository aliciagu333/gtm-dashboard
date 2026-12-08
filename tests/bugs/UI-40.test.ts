// UI-40 (BP-07): Enter during IME composition never submits: skip when isComposing, keyCode 229,
// or within 50 ms after compositionend (by event.timeStamp).
import { describe, expect, it } from "vitest";
import { shouldSubmitOnEnter } from "@/lib/ui/ime";

describe("UI-40 IME-safe Enter", () => {
  it("ignores Enter while composing or right after composition ends", () => {
    expect(shouldSubmitOnEnter({ key: "Enter", isComposing: true, keyCode: 13, timeStamp: 1000 }, { lastCompositionEnd: null })).toBe(false);
    expect(shouldSubmitOnEnter({ key: "Enter", isComposing: false, keyCode: 229, timeStamp: 1000 }, { lastCompositionEnd: null })).toBe(false);
    expect(shouldSubmitOnEnter({ key: "Enter", isComposing: false, keyCode: 13, timeStamp: 1030 }, { lastCompositionEnd: 1000 })).toBe(false);
    expect(shouldSubmitOnEnter({ key: "Enter", isComposing: false, keyCode: 13, timeStamp: 1051 }, { lastCompositionEnd: 1000 })).toBe(true);
    expect(shouldSubmitOnEnter({ key: "a", isComposing: false, keyCode: 65, timeStamp: 2000 }, { lastCompositionEnd: null })).toBe(false);
  });
});
