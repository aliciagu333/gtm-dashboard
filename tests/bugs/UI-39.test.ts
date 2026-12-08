// UI-39 (BP-08): shortcuts never fire while typing; off means off (WCAG 2.1.4).
import { describe, expect, it } from "vitest";
import { createShortcutHandler, DEFAULT_KEYS } from "@/lib/queue/keys";
import { key } from "../support/queue";

describe("UI-39 no verdict while typing", () => {
  it("'a' in a textarea makes no approve request; with shortcuts off 'a' does nothing", () => {
    const acted: string[] = [];
    const mk = (enabled: boolean) =>
      createShortcutHandler({
        settings: () => ({ enabled, keys: DEFAULT_KEYS }),
        focusedCard: () => ({ id: "d1", version: 1 }),
        dialogOpen: () => false,
        act: async (a) => void acted.push(a),
      });
    mk(true)(key("a", { target: { tagName: "TEXTAREA" } }));
    mk(false)(key("a"));
    expect(acted).toEqual([]);
  });
});
