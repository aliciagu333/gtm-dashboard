// BP-14 optional assisted-paste extension (D490), service worker. Plain JS, loaded unpacked, no
// build. The app hands over one approved message through externally_connectable (its own origin
// only); the founder presses the toolbar icon or shortcut in the LinkedIn tab, and fill.js writes
// the text into the focused box. It never clicks, never sends and never reads LinkedIn. It keeps
// no paste tally of its own: the app's log decides, and sends how much room is left today.
import { fillFocused } from "./fill.js";

const MAX_TEXT = 8000;
// A handed-over message goes stale: an opt-out after handover must not reach the box (BP-14 review, D499).
const PENDING_TTL_MS = 5 * 60 * 1000;
const isInt = (n) => typeof n === "number" && Number.isInteger(n);

export function createBackground(deps) {
  const version = deps.version || "1.0.0";
  const now = deps.now || (() => Date.now());
  const fromApp = (sender) => {
    if (!sender || typeof sender.origin !== "string" || !deps.appOrigins.includes(sender.origin)) return false;
    if (sender.url === undefined) return true;
    try {
      return new URL(sender.url).origin === sender.origin;
    } catch {
      return false;
    }
  };
  const read = async (key, fallback) => {
    const got = await deps.storage.get(key);
    return key in got ? got[key] : fallback;
  };

  async function onMessageExternal(msg, sender) {
    if (!fromApp(sender) || !msg || typeof msg !== "object") return undefined;
    if (msg.type === "pending") {
      const ok = typeof msg.stepId === "string" && msg.stepId.length > 0 && msg.stepId.length <= 100 && typeof msg.text === "string" &&
        msg.text.length > 0 && msg.text.length <= MAX_TEXT && isInt(msg.cap) && isInt(msg.todayCount) && msg.cap >= 0 && msg.todayCount >= 0;
      if (!ok) return { ok: false };
      const pending = { stepId: msg.stepId, text: msg.text.replace(/[\r\n]+$/, ""), room: Math.max(0, msg.cap - msg.todayCount), atMs: now() };
      await deps.storage.set({ pending });
      return { ok: true };
    }
    if (msg.type === "clear") {
      await deps.storage.set({ pending: null });
      return { ok: true };
    }
    if (msg.type === "reports") {
      const reports = await read("reports", []);
      await deps.storage.set({ reports: [] });
      return Array.isArray(reports) ? reports : [];
    }
    if (msg.type === "ping") return { ok: true, version };
    return undefined;
  }

  async function onPaste(tab) {
    let host = "";
    try {
      const u = new URL(tab && tab.url ? tab.url : "");
      host = u.protocol === "https:" ? u.hostname : "";
    } catch {
      host = "";
    }
    if (host !== "www.linkedin.com") {
      deps.setBadge("Open a LinkedIn message box first", tab && tab.id);
      return { inserted: false, reason: "wrong_host" };
    }
    let pending = await read("pending", null);
    if (pending && !(now() - pending.atMs < PENDING_TTL_MS)) {
      await deps.storage.set({ pending: null });
      pending = null;
    }
    if (!pending) {
      deps.setBadge("Nothing to paste: press Paste for me in the app first", tab.id);
      return { inserted: false, reason: "nothing_pending" };
    }
    if (!(pending.room > 0)) {
      deps.setBadge("Today's paste limit is reached: use Copy and open", tab.id);
      return { inserted: false, reason: "cap" };
    }
    const r = await deps.inject(tab, pending.text);
    if (!r || r.inserted !== true) {
      deps.setBadge("Click into the message box first", tab.id);
      return { inserted: false, reason: (r && r.reason) || "not_focused" };
    }
    const reports = await read("reports", []);
    const next = [...(Array.isArray(reports) ? reports : []), { type: "pasted", stepId: pending.stepId, method: "extension", version }].slice(-20);
    await deps.storage.set({ pending: null, reports: next });
    deps.setBadge("Pasted. Check it, then press Send yourself.", tab.id);
    return { inserted: true };
  }

  return { onMessageExternal, onPaste };
}

// Chrome wiring (skipped when the module is loaded by the tests).
const c = globalThis.chrome;
if (c && c.runtime && c.runtime.onMessageExternal) {
  const manifest = c.runtime.getManifest();
  const bg = createBackground({
    storage: c.storage.local,
    appOrigins: manifest.externally_connectable.matches.map((m) => m.replace(/\/\*$/, "")),
    version: manifest.version,
    inject: async (tab, text) => {
      const [res] = await c.scripting.executeScript({ target: { tabId: tab.id }, func: fillFocused, args: [text] });
      return res && res.result ? res.result : { inserted: false, reason: "not_focused" };
    },
    setBadge: (text, tabId) => {
      c.action.setTitle({ title: text, tabId });
      c.action.setBadgeText({ text: text.startsWith("Pasted") ? "ok" : "!", tabId });
    },
  });
  c.runtime.onMessageExternal.addListener((msg, sender, respond) => {
    bg.onMessageExternal(msg, sender).then(respond, () => respond(undefined));
    return true;
  });
  c.action.onClicked.addListener((tab) => void bg.onPaste({ id: tab.id, url: tab.url || "" }));
  c.commands.onCommand.addListener((cmd, tab) => {
    if (cmd === "paste-approved" && tab) void bg.onPaste({ id: tab.id, url: tab.url || "" });
  });
}
