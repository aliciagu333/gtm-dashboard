// SEC-38 (BP-14): messages between the app and the extension check sender and origin. A page on
// another origin sends a pending message; it is ignored and nothing is inserted. (With the real
// extension loaded in Chromium, tests/e2e/bp-14-extension.spec.ts repeats this.)
import { describe, expect, it } from "vitest";
import { APP_ORIGIN, LI_TAB, MESSAGE, loadExtensionModule, memoryStorage, type Background, type BackgroundDeps } from "../support/linkedin";

describe("SEC-38 extension messaging checks the sender origin", () => {
  it("ignores another origin and accepts the app's origin", async () => {
    const injected: string[] = [];
    const deps: BackgroundDeps = {
      storage: memoryStorage(),
      appOrigins: [APP_ORIGIN],
      inject: async (_tab, text) => {
        injected.push(text);
        return { inserted: true };
      },
      setBadge: () => {},
    };
    const { createBackground } = await loadExtensionModule<{ createBackground(d: BackgroundDeps): Background }>("background.js");
    const bg = createBackground(deps);
    const msg = { type: "pending", stepId: "s1", text: "<img src=x onerror=alert(1)>", cap: 15, todayCount: 0 };
    await bg.onMessageExternal(msg, { origin: "https://attacker.example", url: "https://attacker.example/" });
    await bg.onPaste(LI_TAB);
    expect(injected).toEqual([]);
    await bg.onMessageExternal({ ...msg, text: MESSAGE }, { origin: APP_ORIGIN, url: `${APP_ORIGIN}/linkedin` });
    await bg.onPaste(LI_TAB);
    expect(injected).toEqual([MESSAGE]);
  });

  it("a sender whose url and origin disagree is ignored", async () => {
    const injected: string[] = [];
    const { createBackground } = await loadExtensionModule<{ createBackground(d: BackgroundDeps): Background }>("background.js");
    const bg = createBackground({ storage: memoryStorage(), appOrigins: [APP_ORIGIN], inject: async (_t, text) => (injected.push(text), { inserted: true }), setBadge: () => {} });
    await bg.onMessageExternal({ type: "pending", stepId: "s1", text: MESSAGE, cap: 15, todayCount: 0 }, { origin: "https://attacker.example", url: `${APP_ORIGIN}/linkedin` });
    await bg.onPaste(LI_TAB);
    expect(injected).toEqual([]);
  });
});
