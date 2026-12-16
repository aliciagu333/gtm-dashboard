// UI-41 (re-test at BP-09): holding "a" for a second approves exactly one card.
import { describe, expect, it } from "vitest";
import { createShortcutHandler, DEFAULT_KEYS } from "@/lib/queue/keys";
import { key } from "../support/queue";

describe("UI-41 held A approves once", () => {
  it("one keydown + 30 repeats = one approve", () => {
    const acted: string[] = [];
    const h = createShortcutHandler({
      settings: () => ({ enabled: true, keys: DEFAULT_KEYS }),
      focusedCard: () => ({ id: "d1", version: 1 }),
      dialogOpen: () => false,
      act: (a) => new Promise<void>(() => void acted.push(a)),
    });
    h(key("a"));
    for (let i = 0; i < 30; i++) h(key("a", { repeat: true }));
    expect(acted).toEqual(["approve"]);
  });
});
