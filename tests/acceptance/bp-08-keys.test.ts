// BP-08 acceptance: keyboard shortcuts (F-S3-07, WCAG 2.1.4, UI-39, UI-41, UI-42). The handler acts
// only on the focused card, never while typing or with a dialog open, never twice on key repeat,
// can be turned off and remapped, and every key has a visible button doing the same action.
import { describe, expect, it } from "vitest";
import { createShortcutHandler, DEFAULT_KEYS, remapKey } from "@/lib/queue/keys";
import { key } from "../support/queue";

function rig(opts: { enabled?: boolean; keys?: Record<string, string>; dialogOpen?: boolean; card?: { id: string; version: number } | null } = {}) {
  const acted: Array<{ action: string; id: string; version: number }> = [];
  let release: (() => void) | null = null;
  const h = createShortcutHandler({
    settings: () => ({ enabled: opts.enabled ?? true, keys: opts.keys ?? DEFAULT_KEYS }),
    focusedCard: () => (opts.card === undefined ? { id: "draft-1", version: 3 } : opts.card),
    dialogOpen: () => opts.dialogOpen ?? false,
    act: (action, card) =>
      new Promise<void>((res) => {
        acted.push({ action, ...card });
        release = res;
      }),
  });
  return { h, acted, ack: () => release?.() };
}

describe("BP-08 verdict keys (F-S3-07)", () => {
  // @spec: prompts/BP-08-review-queue.md "Given each verdict key When pressed with the deck focused Then the matching visible button's action runs"
  it("A, E, S, L, J and K run the same actions as the visible buttons", async () => {
    expect(DEFAULT_KEYS).toEqual({ approve: "a", edit: "e", skip: "s", later: "l", next: "j", prev: "k" });
    for (const [action, k] of Object.entries(DEFAULT_KEYS as Record<string, string>)) {
      const r = rig();
      r.h(key(k));
      expect(r.acted.map((x) => x.action), k).toEqual([action]);
    }
  });

  // @spec: prompts/BP-08-review-queue.md "Given focus in the editor When \"a\" is typed Then no verdict fires; Given shortcuts turned off Then keys do nothing"
  it("no verdict while typing (textarea, input, select, contenteditable, textbox/combobox) or with a dialog open", () => {
    for (const target of [
      { tagName: "TEXTAREA" },
      { tagName: "INPUT" },
      { tagName: "SELECT" },
      { tagName: "DIV", isContentEditable: true },
      { tagName: "DIV", role: "textbox" },
      { tagName: "DIV", role: "combobox" },
    ]) {
      const r = rig();
      r.h(key("a", { target }));
      expect(r.acted, JSON.stringify(target)).toEqual([]);
    }
    const d = rig({ dialogOpen: true });
    d.h(key("s"));
    expect(d.acted).toEqual([]);
  });

  // @spec: prompts/BP-08-review-queue.md "can be turned off or remapped (WCAG 2.1.4)"
  it("shortcuts turned off do nothing; modifier chords are left to the browser", () => {
    const off = rig({ enabled: false });
    off.h(key("s"));
    expect(off.acted).toEqual([]);
    const chord = rig();
    chord.h(key("a", { metaKey: true }));
    chord.h(key("s", { ctrlKey: true }));
    expect(chord.acted).toEqual([]);
  });

  // @spec: prompts/BP-08-review-queue.md "Given a held-down key Then exactly one card is acted on"
  it("a held key acts once; the deck stays locked until the worker acks, then needs a fresh keydown", async () => {
    const r = rig();
    r.h(key("s"));
    for (let i = 0; i < 20; i++) r.h(key("s", { repeat: true }));
    r.h(key("s")); // a fresh press before the ack is still locked
    expect(r.acted).toHaveLength(1);
    r.ack();
    await Promise.resolve();
    await Promise.resolve();
    r.h(key("s", { repeat: true }));
    expect(r.acted).toHaveLength(1);
    r.h(key("s"));
    expect(r.acted).toHaveLength(2);
  });

  // @spec: prompts/BP-08-review-queue.md "Keyboard shortcuts act only on the card that has focus"
  it("acts on the focused card's id and version; with no focused card nothing happens (UI-42)", () => {
    const r = rig({ card: { id: "reply-7", version: 9 } });
    r.h(key("l"));
    expect(r.acted).toEqual([{ action: "later", id: "reply-7", version: 9 }]);
    const none = rig({ card: null });
    none.h(key("l"));
    expect(none.acted).toEqual([]);
  });

  // @spec: prompts/BP-08-review-queue.md "Conflict: \"Already used for …\""
  it("remaps a key; a key already in use is refused with 'Already used for …'", () => {
    const r = remapKey(DEFAULT_KEYS, "skip", "x");
    expect(r.ok && r.keys.skip).toBe("x");
    const clash = remapKey(DEFAULT_KEYS, "skip", "a");
    expect(clash.ok).toBe(false);
    if (!clash.ok) expect(clash.message).toBe("Already used for Approve");
    const remapped = rig({ keys: { ...DEFAULT_KEYS, skip: "x" } });
    remapped.h(key("s"));
    remapped.h(key("x"));
    expect(remapped.acted.map((a) => a.action)).toEqual(["skip"]);
  });
});
