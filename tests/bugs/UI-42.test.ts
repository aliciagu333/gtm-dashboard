// UI-42 (BP-08): the handler reads the focused card's data-item-id and data-version at key time, so
// a re-read that reorders cards mid-session never makes a key act on another card.
import { describe, expect, it } from "vitest";
import { createShortcutHandler, DEFAULT_KEYS } from "@/lib/queue/keys";
import { key } from "../support/queue";

describe("UI-42 acts on the visible card", () => {
  it("after a reorder the acted-on id equals the card focused at key time", () => {
    let focused = { id: "draft-1", version: 1 };
    const acted: string[] = [];
    const h = createShortcutHandler({
      settings: () => ({ enabled: true, keys: DEFAULT_KEYS }),
      focusedCard: () => focused,
      dialogOpen: () => false,
      act: async (_a, c) => void acted.push(c.id),
    });
    focused = { id: "reply-3", version: 2 }; // the deck re-read moved a reply to the top
    h(key("l"));
    expect(acted).toEqual(["reply-3"]);
  });
});
