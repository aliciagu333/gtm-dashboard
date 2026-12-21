// BP-14 flow (b): how the app talks to the optional paste extension (D490). Messages go to the
// extension's fixed id through externally_connectable, which Chromium allows only from the app's
// own origins (SEC-38); Safari and Firefox have no bridge and keep copy-and-open. The app only
// hands over the approved text with the cap and today's count, and reads back "pasted" reports.
// It never talks to LinkedIn (GC-H1).
import type { PendingMessage } from "./assist";

/** Fixed by the public `key` in extension/manifest.json (D496). */
export const EXTENSION_ID = "nmhihplecnakppmggcoanmmejjhngdjm";

export interface PasteReport {
  type: "pasted";
  stepId: string;
  method: "extension";
  version: string;
}

export interface ExtensionBridge {
  /** True when the extension answers (installed and enabled). */
  installed(): Promise<boolean>;
  handOver(p: PendingMessage): Promise<boolean>;
  /** Takes a handed-over message back (the founder may no longer copy it). */
  clear(): Promise<void>;
  /** Queued "pasted" reports since the last read (the extension forgets them once read). */
  reports(): Promise<PasteReport[]>;
}

type SendMessage = (id: string, msg: unknown) => Promise<unknown>;

function chromeSend(): SendMessage | null {
  const c = (globalThis as unknown as { chrome?: { runtime?: { sendMessage?: SendMessage } } }).chrome;
  return typeof c?.runtime?.sendMessage === "function" ? c.runtime.sendMessage.bind(c.runtime) : null;
}

function isReport(x: unknown): x is PasteReport {
  const r = x as Partial<PasteReport> | null;
  return !!r && r.type === "pasted" && typeof r.stepId === "string" && r.method === "extension" && typeof r.version === "string";
}

export function chromeBridge(id: string = EXTENSION_ID): ExtensionBridge {
  const call = async (msg: unknown): Promise<unknown> => {
    const send = chromeSend();
    if (!send) return undefined;
    try {
      return await send(id, msg);
    } catch {
      return undefined;
    }
  };
  return {
    async installed() {
      const r = (await call({ type: "ping" })) as { ok?: boolean } | undefined;
      return r?.ok === true;
    },
    async handOver(p) {
      const r = (await call(p)) as { ok?: boolean } | undefined;
      return r?.ok === true;
    },
    async clear() {
      await call({ type: "clear" });
    },
    async reports() {
      const r = await call({ type: "reports" });
      return Array.isArray(r) ? r.filter(isReport) : [];
    },
  };
}

/** e2e only: an in-page stand-in for the extension (the real one is loaded in
 * tests/e2e/bp-14-extension.spec.ts). `paste` is what happens when the founder presses its icon. */
export function fakeBridge(cfg: { installed: boolean; paste?: "inserted" | "not_focused" }): ExtensionBridge {
  let queued: PasteReport[] = [];
  return {
    async installed() {
      return cfg.installed;
    },
    async handOver(p) {
      if (!cfg.installed) return false;
      if (cfg.paste === "inserted" && p.todayCount < p.cap) queued.push({ type: "pasted", stepId: p.stepId, method: "extension", version: "1.0.0" });
      return true;
    },
    async clear() {
      // The stand-in pastes at handover, so there is nothing left to take back.
    },
    async reports() {
      const out = queued;
      queued = [];
      return out;
    },
  };
}

/**
 * The sample company's bridge (D260): it never reaches the real paste helper, so sample text is
 * never handed to the founder's installed extension and no real paste report lands in the sample.
 * The page falls back to Copy and open.
 */
export function inertBridge(): ExtensionBridge {
  return {
    async installed() {
      return false;
    },
    async handOver() {
      return false;
    },
    async clear() {},
    async reports() {
      return [];
    },
  };
}
