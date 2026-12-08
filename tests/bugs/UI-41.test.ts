// UI-41 (BP-08): a held key acts on exactly one card: e.repeat is ignored and the deck is locked
// until the worker acks.
import { describe, expect, it } from "vitest";
import { createShortcutHandler, DEFAULT_KEYS } from "@/lib/queue/keys";
import { key } from "../support/queue";

describe("UI-41 key repeat acts once", () => {
  it("one keydown + 30 repeats = one skip", () => {
    const acted: string[] = [];
    const h = createShortcutHandler({
      settings: () => ({ enabled: true, keys: DEFAULT_KEYS }),
      focusedCard: () => ({ id: "d1", version: 1 }),
      dialogOpen: () => false,
      act: (a) => new Promise<void>(() => void acted.push(a)), // never acks during the hold
    });
    h(key("s"));
    for (let i = 0; i < 30; i++) h(key("s", { repeat: true }));
    expect(acted).toEqual(["skip"]);
  });
});
