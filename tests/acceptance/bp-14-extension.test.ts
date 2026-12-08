// BP-14 flow (b): the optional MV3 extension (F-S4-18). Plain JS in extension/ (loads unpacked
// with no build step). Its manifest asks only for activeTab, scripting and storage plus the one
// externally_connectable key limited to the app's origin (SEC-37, D490); it accepts messages only
// from the app's origin (SEC-38); it fills only the focused editable box on www.linkedin.com after
// the founder's icon press or shortcut, never reads the page and never clicks (SEC-39, SEC-40).
// The real-browser fill (DOM, "no script runs") is in tests/e2e/bp-14-extension.spec.ts.
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EXT_DIR, APP_ORIGIN, LI_TAB, MESSAGE, loadExtensionModule, memoryStorage, type Background, type BackgroundDeps } from "../support/linkedin";
import { walk } from "../../tooling/checks/_util.mjs";

const manifest = () => JSON.parse(readFileSync(path.join(EXT_DIR, "manifest.json"), "utf8")) as Record<string, unknown>;
const extFiles = (): string[] => (walk([EXT_DIR], { exts: [".js", ".mjs", ".json", ".html"] }) as string[]).filter((f) => !f.includes("node_modules"));

async function background(over: Partial<BackgroundDeps> = {}) {
  const storage = memoryStorage();
  const injected: Array<{ tab: unknown; text: string }> = [];
  const badges: string[] = [];
  const deps: BackgroundDeps = {
    storage,
    appOrigins: [APP_ORIGIN],
    inject: async (tab, text) => {
      injected.push({ tab, text });
      return { inserted: true };
    },
    setBadge: (t) => void badges.push(t),
    ...over,
  };
  const mod = await loadExtensionModule<{ createBackground(d: BackgroundDeps): Background }>("background.js");
  return { bg: mod.createBackground(deps), storage, injected, badges };
}

const pending = (over: Record<string, unknown> = {}) => ({ type: "pending", stepId: "step-1", text: MESSAGE, cap: 15, todayCount: 0, ...over });
const fromApp = { origin: APP_ORIGIN, url: `${APP_ORIGIN}/linkedin` };

describe("manifest (SEC-37)", () => {
  // @spec: prompts/BP-14-linkedin-helper.md "Given the extension Then its manifest requests only the permissions listed in LINKEDIN_HELPER, validates message origins and uses no innerHTML or eval (SEC-37, SEC-38, SEC-39)"
  it("is MV3 with exactly activeTab, scripting and storage, no host permissions, no web-accessible resources, no content scripts", () => {
    const m = manifest();
    expect(m.manifest_version).toBe(3);
    expect([...((m.permissions as string[]) ?? [])].sort()).toEqual(["activeTab", "scripting", "storage"]);
    for (const k of ["host_permissions", "optional_permissions", "optional_host_permissions", "web_accessible_resources", "content_scripts"]) {
      expect({ k, present: k in m }).toEqual({ k, present: false });
    }
    expect(JSON.stringify(m)).not.toContain("<all_urls>");
  });

  // @spec: prompts/BP-14-linkedin-helper.md "the SEC-37 test allows exactly that one manifest key"
  it("externally_connectable lists only exact app origins, never a wildcard host, ids or LinkedIn", () => {
    const ec = manifest().externally_connectable as { matches?: string[]; ids?: string[]; accepts_tls_channel_id?: boolean };
    expect(ec).toBeDefined();
    expect(Object.keys(ec)).toEqual(["matches"]);
    expect(ec.matches!.length).toBeGreaterThan(0);
    expect(ec.matches).toContain(`${APP_ORIGIN}/*`);
    for (const m of ec.matches!) {
      expect({ m, ok: /^(https:\/\/[a-z0-9.-]+|http:\/\/localhost:\d+)\/\*$/.test(m) }).toEqual({ m, ok: true });
      expect(m).not.toMatch(/linkedin|lnkd/i);
    }
  });

  // @spec: docs/spec/LINKEDIN_HELPER.md "The extension stays under about 150 lines (L) and is published with its source and a build hash."
  it("stays small: its code is under about 150 lines", () => {
    const code = extFiles().filter((f) => /\.m?js$/.test(f));
    expect(code.length).toBeGreaterThan(0);
    const lines = code.reduce((n, f) => n + readFileSync(f, "utf8").split("\n").filter((l) => l.trim()).length, 0);
    expect(lines).toBeLessThanOrEqual(180);
  });
});

describe("messages from the app (SEC-38, D490)", () => {
  // @spec: prompts/BP-14-linkedin-helper.md "Given the app sends a message to the extension from a different origin, or the extension is asked to fill with no focused editable box Then nothing is inserted (SEC-38)"
  it("a pending message from another origin, an extension id or a look-alike host is ignored and stores nothing", async () => {
    const { bg, storage, injected } = await background();
    for (const sender of [
      { origin: "https://evil.example", url: "https://evil.example/x" },
      { origin: "https://gtm-dashboard.pages.dev.evil.example", url: "https://gtm-dashboard.pages.dev.evil.example/" },
      { origin: "http://gtm-dashboard.pages.dev", url: "http://gtm-dashboard.pages.dev/" },
      { id: "abcdefghijklmnopabcdefghijklmnop" },
      {},
    ]) {
      await bg.onMessageExternal(pending(), sender);
    }
    expect(Object.keys(storage.data)).toEqual([]);
    expect(await bg.onPaste(LI_TAB)).toMatchObject({ inserted: false });
    expect(injected).toEqual([]);
  });

  // @spec: prompts/BP-14-linkedin-helper.md "the extension checks sender origin and the cap"
  it("keeps one pending message from the app; a newer one replaces it; malformed messages are ignored", async () => {
    const { bg, storage } = await background();
    await bg.onMessageExternal(pending({ stepId: "a" }), fromApp);
    await bg.onMessageExternal(pending({ stepId: "b", text: "Second" }), fromApp);
    await bg.onMessageExternal({ type: "pending", stepId: 5, text: { html: "<b>x</b>" } }, fromApp);
    const stored = JSON.stringify(storage.data);
    expect(stored).toContain('"b"');
    expect(stored).not.toContain('"a"');
    expect(stored).not.toContain("<b>");
  });

  // @spec: prompts/BP-14-linkedin-helper.md "fills only the focused box, never clicks"
  it("the icon press fills the pending text once in the LinkedIn tab, then queues a pasted report for the app", async () => {
    const { bg, injected } = await background();
    await bg.onMessageExternal(pending({ text: `${MESSAGE}\n\n` }), fromApp);
    const r = await bg.onPaste(LI_TAB);
    expect(r.inserted).toBe(true);
    expect(injected).toEqual([{ tab: LI_TAB, text: MESSAGE }]);
    const again = await bg.onPaste(LI_TAB);
    expect(again.inserted).toBe(false);
    const reports = (await bg.onMessageExternal({ type: "reports" }, fromApp)) as Array<Record<string, unknown>>;
    expect(reports).toEqual([expect.objectContaining({ type: "pasted", stepId: "step-1", method: "extension" })]);
    expect(await bg.onMessageExternal({ type: "reports" }, fromApp)).toEqual([]);
  });

  // @spec: CLAUDE.md "opt-outs immediate everywhere"
  it("a handed-over message goes stale after 5 minutes, and the app can clear it at once", async () => {
    let t = 1_000_000;
    const { bg, injected } = await background({ now: () => t });
    await bg.onMessageExternal(pending(), fromApp);
    t += 5 * 60 * 1000;
    expect((await bg.onPaste(LI_TAB)).reason).toBe("nothing_pending");
    await bg.onMessageExternal(pending(), fromApp);
    expect(await bg.onMessageExternal({ type: "clear" }, fromApp)).toEqual({ ok: true });
    expect((await bg.onPaste(LI_TAB)).reason).toBe("nothing_pending");
    expect(injected).toEqual([]);
  });

  // @spec: prompts/BP-14-linkedin-helper.md "reports \"pasted\" back (queued if the app tab is closed)"
  it("reports are handed only to the app origin", async () => {
    const { bg } = await background();
    await bg.onMessageExternal(pending(), fromApp);
    await bg.onPaste(LI_TAB);
    expect(await bg.onMessageExternal({ type: "reports" }, { origin: "https://evil.example" })).toBeUndefined();
    expect((await bg.onMessageExternal({ type: "reports" }, fromApp)) as unknown[]).toHaveLength(1);
  });

  // @spec: docs/spec/LINKEDIN_HELPER.md "the host is `www.linkedin.com`"
  it("refuses outside www.linkedin.com and when the app's cap has no room, with the badge text and nothing inserted", async () => {
    const { bg, injected, badges } = await background();
    await bg.onMessageExternal(pending(), fromApp);
    expect((await bg.onPaste({ id: 3, url: "https://www.linkedin.com.evil.example/in/x" })).inserted).toBe(false);
    expect((await bg.onPaste({ id: 3, url: "https://example.com/" })).inserted).toBe(false);
    const full = await background();
    await full.bg.onMessageExternal(pending({ cap: 15, todayCount: 15 }), fromApp);
    expect((await full.bg.onPaste(LI_TAB)).inserted).toBe(false);
    expect(injected).toEqual([]);
    expect(full.injected).toEqual([]);
    expect(badges.length + full.badges.length).toBeGreaterThan(0);
  });

  // @spec: docs/spec/LINKEDIN_HELPER.md "If a check fails, nothing is inserted and a badge says \"Click into the message box first\"."
  it("no focused editable box: the badge says 'Click into the message box first' and no report is queued", async () => {
    const { bg, badges } = await background({ inject: async () => ({ inserted: false, reason: "not_focused" }) });
    await bg.onMessageExternal(pending(), fromApp);
    expect((await bg.onPaste(LI_TAB)).inserted).toBe(false);
    expect(badges.join(" ")).toContain("Click into the message box first");
    expect(await bg.onMessageExternal({ type: "reports" }, fromApp)).toEqual([]);
  });

  // @spec: prompts/BP-14-linkedin-helper.md "is the count's source of truth"
  it("keeps no paste count of its own: only the pending message and queued reports are stored", async () => {
    const { bg, storage } = await background();
    await bg.onMessageExternal(pending(), fromApp);
    await bg.onPaste(LI_TAB);
    expect(JSON.stringify(storage.data)).not.toMatch(/count/i);
  });
});

describe("static rules on the extension source (SEC-39, SEC-40, GC-H1)", () => {
  // @spec: docs/spec/BUG_PREVENTION.md "Lint bans innerHTML in `extension/**`."
  it("no innerHTML, outerHTML, insertAdjacentHTML, document.write, eval or new Function, and no secrets", () => {
    expect(existsSync(EXT_DIR)).toBe(true);
    expect(extFiles().length).toBeGreaterThan(1);
    for (const f of extFiles()) {
      const t = readFileSync(f, "utf8");
      expect({ f, hit: t.match(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\s*\(|new\s+Function\s*\(|setTimeout\s*\(\s*["'`]/)?.[0] ?? null }).toEqual({ f, hit: null });
      expect({ f, secret: /sk-ant-|GOCSPX-|BEGIN [A-Z ]*PRIVATE KEY|apiKey|access_token/i.test(t) }).toEqual({ f, secret: false });
    }
  });

  // @spec: docs/spec/BUG_PREVENTION.md "no `querySelector`/`innerText` reads on linkedin pages except `document.activeElement` writes"
  it("reads nothing from LinkedIn pages: no selectors, page text, fetch or storage of page data", () => {
    const code = extFiles().filter((x) => /\.m?js$/.test(x));
    expect(code.length).toBeGreaterThan(0);
    for (const f of code) {
      const t = readFileSync(f, "utf8");
      const hit = t.match(/querySelector(All)?\s*\(|getElementsBy\w+\s*\(|getElementById\s*\(|\.innerText\b|\.textContent\s*[^=\s]|\bfetch\s*\(|XMLHttpRequest|MutationObserver|document\.body\b|\.value\s*[;,)]/)?.[0] ?? null;
      expect({ f, hit }).toEqual({ f, hit: null });
    }
  });

  // @spec: docs/spec/LINKEDIN_HELPER.md "A CI test fails on send-button selectors, keyboard event dispatch, `form.submit`, `Enter` or `.click()`."
  it("never clicks, submits, presses keys or dispatches events", () => {
    const code = extFiles().filter((x) => /\.m?js$/.test(x));
    expect(code.length).toBeGreaterThan(0);
    for (const f of code) {
      const t = readFileSync(f, "utf8");
      const hit = t.match(/\.click\s*\(|\.submit\s*\(|requestSubmit|dispatchEvent|KeyboardEvent|MouseEvent|PointerEvent|["'`]Enter["'`]|keyCode|\bsend\b[^\n]*button/i)?.[0] ?? null;
      expect({ f, hit }).toEqual({ f, hit: null });
    }
  });
});
