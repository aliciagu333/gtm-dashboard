/**
 * Draft autosave (UI-56, BP-07): edits save after a quiet pause, the state reads "unsaved" while
 * dirty, and leaving with a dirty draft is caught (beforeUnload true → the browser prompts; flush
 * saves now). Timers and the clock are injected so tests drive them.
 */
import { nowMs as clockNow } from "../clock";

export type AutosaveState = "saved" | "unsaved" | "saving" | "error";

export interface AutosaveOptions {
  save: (value: string) => Promise<void>;
  delayMs?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  onState?: (s: AutosaveState) => void;
}

export interface Autosave {
  change(value: string): void;
  state(): AutosaveState;
  flush(): Promise<void>;
  idle(): Promise<void>;
  beforeUnload(): boolean;
}

export function createAutosave(opts: AutosaveOptions): Autosave {
  const delay = opts.delayMs ?? 800;
  const now = opts.now ?? clockNow;
  const setTimer = opts.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  let pending: string | null = null;
  let lastChange = 0;
  let st: AutosaveState = "saved";
  let inflight: Promise<void> = Promise.resolve();
  let handle: unknown = null;

  const set = (s: AutosaveState) => {
    st = s;
    opts.onState?.(s);
  };

  const doSave = (): Promise<void> => {
    if (pending === null) return inflight;
    const value = pending;
    pending = null;
    set("saving");
    inflight = inflight
      .then(() => opts.save(value))
      .then(
        () => set(pending === null ? "saved" : "unsaved"),
        () => {
          if (pending === null) pending = value; // keep the text; retry on the next change/flush
          set("error");
        },
      );
    return inflight;
  };

  const tick = () => {
    handle = null;
    if (pending === null) return;
    const wait = lastChange + delay - now();
    if (wait > 0) {
      handle = setTimer(tick, wait);
      return;
    }
    void doSave();
  };

  return {
    change(value: string) {
      pending = value;
      lastChange = now();
      set("unsaved");
      if (handle === null) handle = setTimer(tick, delay);
    },
    state: () => st,
    async flush() {
      if (handle !== null) {
        clearTimer(handle);
        handle = null;
      }
      await doSave();
    },
    idle: () => inflight,
    beforeUnload: () => pending !== null || st === "saving" || st === "error",
  };
}
