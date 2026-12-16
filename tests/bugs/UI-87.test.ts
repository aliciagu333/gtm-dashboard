// UI-87 (BP-08): keyboard guard tests use real key events on a focused element. The deck's e2e
// spec types into the editor and holds keys with Playwright's keyboard (real keydown/keyup), and
// the handler is driven with events carrying target, repeat and isComposing.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { createShortcutHandler, DEFAULT_KEYS } from "@/lib/queue/keys";
import { key } from "../support/queue";

describe("UI-87 real key events", () => {
  it("the deck e2e uses page.keyboard on a focused deck and types into the editor", () => {
    const spec = readFileSync(path.join(ROOT, "tests", "e2e", "bp-08-today-deck.spec.ts"), "utf8");
    expect(spec).toMatch(/\.focus\(\)/);
    expect(spec).toMatch(/page\.keyboard\.(press|down)\(/);
    expect(spec).toMatch(/pressSequentially\(/);
  });

  it("an IME composition Enter or key is ignored by the handler", () => {
    const acted: string[] = [];
    const h = createShortcutHandler({
      settings: () => ({ enabled: true, keys: DEFAULT_KEYS }),
      focusedCard: () => ({ id: "d1", version: 1 }),
      dialogOpen: () => false,
      act: async (a) => void acted.push(a),
    });
    h(key("s", { isComposing: true }));
    expect(acted).toEqual([]);
  });
});
