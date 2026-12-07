// BP-14 GC-H1 CI proof, static half: no code or extension file clicks, submits, presses Enter or
// sends on LinkedIn. The check lives in tooling/checks/linkedin-send.mjs, runs in the verify
// "checks" rung, passes on the real tree and fails on planted files. The network half (no fetch,
// XHR, image or script request to a LinkedIn host; only the founder-requested window.open) is in
// tests/e2e/bp-14-linkedin.spec.ts.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../support/helpers";
import { scanLinkedInSend } from "../../tooling/checks/linkedin-send.mjs";

function planted(name: string, text: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "li-send-"));
  mkdirSync(path.join(dir, "src", "lib", "linkedin"), { recursive: true });
  const f = path.join(dir, "src", "lib", "linkedin", name);
  writeFileSync(f, text);
  return dir;
}

describe("GC-H1 static check", () => {
  // @spec: prompts/BP-14-linkedin-helper.md "Given the code base and the extension When CI's static and network checks run Then no code clicks, submits or sends on LinkedIn and no request goes to LinkedIn from the app (GC-H1, F-S4-18)"
  it("passes on the real src/ and extension/ (both exist)", () => {
    expect(existsSync(path.join(ROOT, "src", "lib", "linkedin"))).toBe(true);
    expect(existsSync(path.join(ROOT, "extension", "manifest.json"))).toBe(true);
    const r = scanLinkedInSend([path.join(ROOT, "src"), path.join(ROOT, "extension")]);
    expect(r.violations).toEqual([]);
    expect(r.ok).toBe(true);
  });

  // @spec: docs/spec/LINKEDIN_HELPER.md "A CI test fails on send-button selectors, keyboard event dispatch, `form.submit`, `Enter` or `.click()`."
  it("fails on each planted send action", () => {
    const plants: Record<string, string> = {
      "click.ts": "export const go = (b: HTMLElement) => b.click();",
      "selector.ts": "export const s = 'button.msg-form__send-button';",
      "keys.ts": "export const k = (el: Element) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));",
      "submit.ts": "export const f = (form: HTMLFormElement) => form.submit();",
      "request-submit.ts": "export const f = (form: HTMLFormElement) => form.requestSubmit();",
      "enter.ts": "export const ENTER = 'Enter';",
      "invite.ts": "export const url = 'https://www.linkedin.com/voyager/api/growth/normInvitations';",
    };
    for (const [name, text] of Object.entries(plants)) {
      const r = scanLinkedInSend([planted(name, text)]);
      expect({ name, ok: r.ok }).toEqual({ name, ok: false });
    }
  });

  // @spec: prompts/BP-14-linkedin-helper.md "Opening the profile tab with `window.open(url, '_blank', 'noopener')` is a navigation the founder asked for, not an app request"
  it("allows the founder-requested window.open with noopener, and fails a LinkedIn fetch, an open without noopener or a LinkedIn image", () => {
    expect(scanLinkedInSend([planted("ok.ts", "export const o = (u: string) => window.open(u, '_blank', 'noopener');")]).ok).toBe(true);
    expect(scanLinkedInSend([planted("fetch.ts", "export const f = () => fetch('https://www.linkedin.com/in/x/');")]).ok).toBe(false);
    expect(scanLinkedInSend([planted("opener.ts", "export const o = (u: string) => window.open(u, '_blank');")]).ok).toBe(false);
    expect(scanLinkedInSend([planted("img.ts", "export const i = () => { const im = new Image(); im.src = 'https://media.licdn.com/x.png'; return im; };")]).ok).toBe(false);
  });

  // @spec: prompts/BP-14-linkedin-helper.md "CI proof (GC-H1): static checks that no code or extension file contains click, submit, Enter or send actions against LinkedIn"
  it("runs in the verify checks rung over src/ and extension/", () => {
    const v = readFileSync(path.join(ROOT, "tooling", "verify.mjs"), "utf8");
    expect(v).toMatch(/scanLinkedInSend\(/);
    expect(v).toMatch(/"linkedin-send"/);
    expect(v).toMatch(/rel\("extension"\)/);
  });
});
