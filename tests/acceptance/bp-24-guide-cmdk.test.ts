// BP-24 tests-first (tests-ahead draft): the guided first week (F-S1-09), the ⌘K command menu and
// the "?" shortcut sheet (F-S1-11 Should part, D572), and the public page, README and privacy links
// (F-S1-12, D572).
//
// Module API these tests fix for the builder:
//   @/lib/guide/week
//     GUIDE_TASKS: { id, title }[]  (7)
//     guideState(db, ws, { nowMs }) -> { today: { id } | null, done: string[], hidden: boolean, day: number }
//     completeGuideTask(db, ctx, { taskId, idempotencyId }) / hideGuide(db, ctx, { idempotencyId })  (runAction)
//   @/lib/cmdk/commands
//     commandsFor(role, { mode }) -> { id, label, permission, run? , href? }[]  (role-filtered via src/lib/ui/permissions.ts can())
//     isCommandMenuKey(ev, platform: "mac" | "other") -> boolean; onCommandMenuKey(ev, platform, open) (prevents the default)
//   @/lib/cmdk/help-sheet
//     shortcutSheet({ enabled, keys }) -> { action, key: string | null, remapped: boolean }[]   (reads BP-08's DEFAULT_KEYS)
//     isHelpKey(ev) -> boolean   ("?" outside a text field only)
//   @/lib/compliance/footer  renderFooter (BP-07) carries legal_identity.privacy_url
//   @/lib/public/links       DEFAULT_PRIVACY_PATH = "/privacy"; defaultPrivacyUrl(siteOrigin)
import { describe, it, expect, afterEach } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { openMemoryDb, type Db } from "../support/db";
import { DAY, ROOT, T0, ownerCtx } from "../support/extras";
import { GUIDE_TASKS, guideState, completeGuideTask, hideGuide } from "@/lib/guide/week";
import { commandsFor, isCommandMenuKey, onCommandMenuKey } from "@/lib/cmdk/commands";
import { shortcutSheet, isHelpKey } from "@/lib/cmdk/help-sheet";
import { DEFAULT_KEYS } from "@/lib/queue/keys";
import { can } from "@/lib/ui/permissions";
import { DEFAULT_PRIVACY_PATH, defaultPrivacyUrl } from "@/lib/public/links";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});
const wsOf = async (d: Db) => (await d.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
const ev = (over: Record<string, unknown>) => {
  let prevented = false;
  return {
    key: "k",
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    target: { tagName: "BODY", isContentEditable: false },
    preventDefault: () => void (prevented = true),
    wasPrevented: () => prevented,
    ...over,
  };
};

describe("BP-24 guided first week (F-S1-09)", () => {
  it("7 tasks, one a day; progress is kept; hiding the guide hides all of it", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "Given the guide Then it has 7 tasks, hiding it hides all, and progress is kept (F-S1-09)"
    expect(GUIDE_TASKS).toHaveLength(7);
    expect(new Set(GUIDE_TASKS.map((t) => t.id)).size).toBe(7);
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const d0 = await guideState(db, ws, { nowMs: T0 });
    expect(d0).toMatchObject({ hidden: false, done: [] });
    expect(d0.today?.id).toBe(GUIDE_TASKS[0].id);
    expect((await completeGuideTask(db, ownerCtx(ws), { taskId: GUIDE_TASKS[0].id, idempotencyId: "g1" })).ok).toBe(true);
    // one a day: the next task appears tomorrow, not now
    expect((await guideState(db, ws, { nowMs: T0 + 60_000 })).today).toBeNull();
    const d1 = await guideState(db, ws, { nowMs: T0 + DAY });
    expect(d1.today?.id).toBe(GUIDE_TASKS[1].id);
    expect(d1.done).toEqual([GUIDE_TASKS[0].id]);
    expect((await hideGuide(db, ownerCtx(ws), { idempotencyId: "g-hide" })).ok).toBe(true);
    const hidden = await guideState(db, ws, { nowMs: T0 + 2 * DAY });
    expect(hidden.hidden).toBe(true);
    expect(hidden.today).toBeNull();
    expect(hidden.done).toEqual([GUIDE_TASKS[0].id]);
  });
});

describe("BP-24 ⌘K command menu (F-S1-11)", () => {
  it("⌘K on Mac and Ctrl+K elsewhere open the menu, and the browser's own shortcut is prevented", () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "Given ⌘K on Mac and Ctrl+K on Windows and Linux, in Chromium, Firefox and WebKit Then the menu opens and the browser's own shortcut does not (F-S1-11)"
    expect(isCommandMenuKey(ev({ metaKey: true }), "mac")).toBe(true);
    expect(isCommandMenuKey(ev({ ctrlKey: true }), "other")).toBe(true);
    expect(isCommandMenuKey(ev({ ctrlKey: true }), "mac")).toBe(false);
    expect(isCommandMenuKey(ev({ metaKey: true }), "other")).toBe(false);
    expect(isCommandMenuKey(ev({}), "other")).toBe(false);
    expect(isCommandMenuKey(ev({ ctrlKey: true, key: "K", shiftKey: true }), "other")).toBe(false);
    let opened = 0;
    const e = ev({ ctrlKey: true });
    onCommandMenuKey(e, "other", () => void opened++);
    expect(opened).toBe(1);
    expect(e.wasPrevented()).toBe(true);
    const plain = ev({ key: "j" });
    onCommandMenuKey(plain, "other", () => void opened++);
    expect(opened).toBe(1);
    expect(plain.wasPrevented()).toBe(false);
  });

  it("only actions the role may take are listed, every one runs or navigates, and sample mode lists no approve or send", () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "Given ⌘K as the Owner Then only allowed actions are listed and each works (F-S1-11)"
    const owner = commandsFor("owner", { mode: "connected" });
    expect(owner.length).toBeGreaterThan(5);
    for (const c of owner) {
      expect(can("owner", c.permission), c.id).not.toBe(false);
      expect(typeof c.run === "function" || typeof c.href === "string", c.id).toBe(true);
    }
    // the rules for the other roles stay in the permissions map so BP-32 only switches them on
    for (const role of ["admin", "member", "viewer"] as const) {
      for (const c of commandsFor(role, { mode: "connected" })) expect(can(role, c.permission), `${role} ${c.id}`).not.toBe(false);
    }
    const viewer = commandsFor("viewer", { mode: "connected" }).map((c) => c.permission);
    expect(viewer.filter((p) => p.search(/approve|send/) >= 0)).toEqual([]);
    const sample = commandsFor("owner", { mode: "sample" }).map((c) => c.permission);
    expect(sample.filter((p) => p.search(/approve|send/) >= 0)).toEqual([]);
  });
});

describe("BP-24 the ? shortcut sheet (F-S1-11, D572)", () => {
  it("lists BP-08's keys, shows a remapped key as remapped and turned-off keys as off", () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "the sheet reads BP-08's shortcut registry and `user_settings` remaps, so a remapped or turned-off key is shown as such"
    const base = shortcutSheet({ enabled: true, keys: DEFAULT_KEYS });
    expect(base.map((r) => r.action).sort()).toEqual(Object.keys(DEFAULT_KEYS).sort());
    expect(base.every((r) => r.remapped === false)).toBe(true);
    const remapped = shortcutSheet({ enabled: true, keys: { ...DEFAULT_KEYS, approve: "y" } });
    expect(remapped.find((r) => r.action === "approve")).toMatchObject({ key: "y", remapped: true });
    const off = shortcutSheet({ enabled: false, keys: DEFAULT_KEYS });
    expect(off.every((r) => r.key === null)).toBe(true);
  });

  it("? opens the sheet, but types normally inside a text field", () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "| HELP.sheet | \"?\" shortcut sheet | Owner | Any page | Presses ? | Sheet lists current keys | None | Typing in a field: ? types normally |"
    expect(isHelpKey(ev({ key: "?", shiftKey: true }))).toBe(true);
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT"]) expect(isHelpKey(ev({ key: "?", shiftKey: true, target: { tagName, isContentEditable: false } })), tagName).toBe(false);
    expect(isHelpKey(ev({ key: "?", shiftKey: true, target: { tagName: "DIV", isContentEditable: true } }))).toBe(false);
  });
});

describe("BP-24 public page, README and privacy (F-S1-12, D572)", () => {
  it("every email footer links the privacy policy, which defaults to the production site's /privacy", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "re-tests that every email footer carries `legal_identity.privacy_url` (BP-07's footer), which defaults to the production site's `/privacy`"
    const { renderFooter } = await import("@/lib/compliance/footer");
    expect(DEFAULT_PRIVACY_PATH).toBe("/privacy");
    expect(defaultPrivacyUrl("https://gtm-dashboard.pages.dev")).toBe("https://gtm-dashboard.pages.dev/privacy");
    const legal = { legal_entity: "Example Labs Inc.", postal_address: "1 Main St, Springfield, IL 62701, USA", privacy_url: "https://gtm-dashboard.pages.dev/privacy", retention_months: 12 };
    const sender = { name: "Avery Founder", company: "Example Labs Inc.", unsubscribeUrl: "https://gtm-dashboard.pages.dev/u/TOKEN" };
    expect(renderFooter(legal, sender)).toContain("https://gtm-dashboard.pages.dev/privacy");
  });

  it("the README states the value in one line and links the privacy policy", () => {
    // @spec: docs/design/FEATURES.md "Page states value in one line; privacy policy linked from sign-up and every email footer"
    const readme = readFileSync(path.join(ROOT, "README.md"), "utf8");
    const firstPara = readme.split(/\n\s*\n/).find((p) => !p.startsWith("#") && p.trim().length > 0) ?? "";
    expect(firstPara.split("\n").length).toBe(1);
    expect(firstPara.split(/\s+/).length).toBeLessThanOrEqual(30);
    expect(readme).toMatch(/\/privacy\b/);
    expect(existsSync(path.join(ROOT, "src", "app", "privacy"))).toBe(true);
  });
});
