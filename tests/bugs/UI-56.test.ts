// UI-56 (BP-07): edits autosave (debounced) with an "unsaved" indicator, and leaving with a dirty
// draft is caught (persisted or a prompt).
import { describe, expect, it } from "vitest";
import { createAutosave } from "@/lib/drafts/autosave";

describe("UI-56 autosave", () => {
  it("debounces, shows unsaved while dirty, and flushes on leave", async () => {
    const saved: string[] = [];
    let t = 0;
    const timers: Array<{ at: number; fn: () => void }> = [];
    const a = createAutosave({
      save: async (v: string) => void saved.push(v),
      delayMs: 800,
      now: () => t,
      setTimer: (fn, ms) => timers.push({ at: t + ms, fn }),
    });
    a.change("Hi Da");
    a.change("Hi Dana");
    expect(a.state()).toBe("unsaved");
    t = 900;
    for (const x of timers.splice(0)) if (x.at <= t) x.fn();
    await a.idle();
    expect(saved).toEqual(["Hi Dana"]);
    expect(a.state()).toBe("saved");
    a.change("Hi Dana, more");
    expect(a.beforeUnload()).toBe(true); // dirty: the browser shows its prompt
    await a.flush();
    expect(saved.at(-1)).toBe("Hi Dana, more");
    expect(a.beforeUnload()).toBe(false);
  });
});
