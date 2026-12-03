import { describe, expect, it } from "vitest";
import { STATUS_WORDS, statusMeta } from "@/lib/ui/status-words";

// SCREENS_SPEC §8 + UI_COPY rule 7: the status words are fixed and each always comes
// with a color and an icon (color is never the only signal, STYLE_TOKENS rule 3).
describe("fixed status words", () => {
  it("is exactly the seven fixed words", () => {
    expect([...STATUS_WORDS]).toEqual([
      "Ready",
      "Needs you",
      "Waiting",
      "Paused",
      "Stopped",
      "Stalled",
      "Done",
    ]);
  });

  it("gives every word a tone and a non-empty icon name", () => {
    for (const w of STATUS_WORDS) {
      const m = statusMeta(w);
      expect(m.word).toBe(w);
      expect(["green", "amber", "red", "grey"]).toContain(m.tone);
      expect(m.icon.length).toBeGreaterThan(0);
    }
  });

  it("keeps the fixed color meanings (green=done/healthy, red=blocked/stopped)", () => {
    expect(statusMeta("Ready").tone).toBe("green");
    expect(statusMeta("Done").tone).toBe("green");
    expect(statusMeta("Stopped").tone).toBe("red");
    expect(statusMeta("Stalled").tone).toBe("red");
    expect(statusMeta("Needs you").tone).toBe("amber");
  });
});
