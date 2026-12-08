// BP-24 Tier 2 (written with the code): tip of the day (F-S1-14, D573), the guided first week
// (F-S1-09), the command menu and the "?" sheet (F-S1-11, D572).
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { openMemoryDb, type Db } from "../support/db";
import { TIPS, NEEDS_YOU_ORDER } from "@/lib/tips/library";
import { topNeedsYouType, pickTip } from "@/lib/tips/pick";
import { todayTip, setTipsEnabled } from "@/lib/tips/today";
import { seedSampleCompany } from "@/lib/sample/workspace";
import { GUIDE_TASKS, guideState, completeGuideTask, hideGuide } from "@/lib/guide/week";
import { commandsFor, isCommandMenuKey, onCommandMenuKey, filterCommands } from "@/lib/cmdk/commands";
import { shortcutSheet, isHelpKey } from "@/lib/cmdk/help-sheet";
import { can } from "@/lib/ui/permissions";

const ROOT = process.cwd();
const DAY = 86_400_000;
const T0 = Date.parse("2026-12-21T15:00:00Z");
const ownerCtx = (ws: string) => ({ role: "owner" as const, ws, actorId: null });
let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});
const wsOf = async (d: Db) => (await d.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;

function docTips() {
  return readFileSync(path.join(ROOT, "docs", "content", "TIPS.md"), "utf8")
    .split("\n")
    .filter((l) => l.startsWith("| TIP-"))
    .map((l) => l.split("|").slice(1, -1).map((c) => c.trim()))
    .map(([id, type, text, sourceLabel, url, date, tier]) => ({ id, type, text, sourceLabel, url, date, tier }));
}

describe("tip of the day (F-S1-14)", () => {
  it("the library is TIPS.md and every tip is structurally valid", () => {
    const doc = docTips();
    expect(TIPS.map((t) => ({ id: t.id, type: t.type, text: t.text, sourceLabel: t.sourceLabel, url: t.url, date: t.date, tier: t.tier }))).toEqual(doc);
    for (const t of TIPS) {
      expect(t.url, t.id).toMatch(/^https:\/\/\S+$/);
      expect(t.date, t.id).toMatch(/^\d{4}(-\d{2}(-\d{2})?)?( \(read\))?$/);
      expect(["T1", "T2", "T3"], t.id).toContain(t.tier);
      expect(t.text.split(/\s+/).length, t.id).toBeLessThanOrEqual(25);
    }
    for (const type of NEEDS_YOU_ORDER) expect(TIPS.filter((t) => t.type === type && !t.hidden).length, type).toBeGreaterThanOrEqual(30);
  });

  it("matches the most urgent Needs-you cell", () => {
    expect(topNeedsYouType({ replies: 0, linkedin: 3, next24h: 1, approve: 9 })).toBe("linkedin");
    expect(topNeedsYouType({ replies: 1, linkedin: 3 })).toBe("replies");
    expect(topNeedsYouType({})).toBeNull();
    for (const type of NEEDS_YOU_ORDER) expect(pickTip({ type, nowMs: T0 })!.type).toBe(type);
  });

  it("90 days per type: no repeat within 30 days, and a hidden tip never shows", () => {
    for (const type of NEEDS_YOU_ORDER) {
      const hiddenId = TIPS.find((t) => t.type === type)!.id;
      const tips = TIPS.map((t) => (t.id === hiddenId ? { ...t, hidden: true } : t));
      const shown: { id: string; atMs: number }[] = [];
      for (let day = 0; day < 90; day++) {
        const nowMs = T0 + day * DAY;
        const t = pickTip({ type, nowMs, tips })!;
        expect(t.id).not.toBe(hiddenId);
        expect(shown.filter((s) => s.atMs > nowMs - 30 * DAY).map((s) => s.id), `${type} day ${day}`).not.toContain(t.id);
        shown.push({ id: t.id, atMs: nowMs });
      }
    }
  });

  it("names the person who actually replied, and the off switch hides the tip", async () => {
    db = await openMemoryDb();
    const s = await seedSampleCompany(db);
    const t = await todayTip(db, s.ws, { nowMs: T0 });
    expect(t).toMatchObject({ needsYouType: "replies", personName: s.replyFrom });
    expect((await setTipsEnabled(db, ownerCtx(s.ws), { enabled: false, idempotencyId: "tips-off" })).ok).toBe(true);
    expect(await todayTip(db, s.ws, { nowMs: T0 })).toBeNull();
    expect((await setTipsEnabled(db, ownerCtx(s.ws), { enabled: true, idempotencyId: "tips-on" })).ok).toBe(true);
    expect(await todayTip(db, s.ws, { nowMs: T0 })).not.toBeNull();
  });

  it("tips:check is hand-run and never part of CI; the generated library is up to date", () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> };
    expect(pkg.scripts["tips:check"]).toBeTruthy();
    expect(readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf8")).not.toMatch(/tips:check/);
    const before = readFileSync(path.join(ROOT, "src", "lib", "tips", "library.data.json"), "utf8");
    execFileSync("node", ["tooling/tips/tips-gen.mjs"], { cwd: ROOT });
    expect(readFileSync(path.join(ROOT, "src", "lib", "tips", "library.data.json"), "utf8")).toBe(before);
  });
});

describe("guided first week (F-S1-09)", () => {
  it("7 tasks, one a day; progress is kept; hiding hides all of it", async () => {
    expect(GUIDE_TASKS).toHaveLength(7);
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const d0 = await guideState(db, ws, { nowMs: T0 });
    expect(d0).toMatchObject({ hidden: false, done: [], day: 1 });
    expect(d0.today?.id).toBe(GUIDE_TASKS[0].id);
    expect((await completeGuideTask(db, ownerCtx(ws), { taskId: GUIDE_TASKS[0].id, idempotencyId: "g1", nowMs: T0 })).ok).toBe(true);
    expect((await guideState(db, ws, { nowMs: T0 + 60_000 })).today).toBeNull();
    const d1 = await guideState(db, ws, { nowMs: T0 + DAY });
    expect(d1.today?.id).toBe(GUIDE_TASKS[1].id);
    expect(d1.done).toEqual([GUIDE_TASKS[0].id]);
    expect((await completeGuideTask(db, ownerCtx(ws), { taskId: "nope", idempotencyId: "g2", nowMs: T0 })).ok).toBe(false);
    expect((await hideGuide(db, ownerCtx(ws), { idempotencyId: "g-hide" })).ok).toBe(true);
    const hidden = await guideState(db, ws, { nowMs: T0 + 2 * DAY });
    expect(hidden).toMatchObject({ hidden: true, today: null, done: [GUIDE_TASKS[0].id] });
  });
});

describe("command menu and shortcut sheet (F-S1-11)", () => {
  const ev = (over: Record<string, unknown>) => {
    let prevented = false;
    return { key: "k", preventDefault: () => void (prevented = true), prevented: () => prevented, ...over };
  };

  it("⌘K on a Mac and Ctrl+K elsewhere open it, preventing the browser's own shortcut", () => {
    expect(isCommandMenuKey(ev({ metaKey: true }), "mac")).toBe(true);
    expect(isCommandMenuKey(ev({ ctrlKey: true }), "other")).toBe(true);
    expect(isCommandMenuKey(ev({ ctrlKey: true }), "mac")).toBe(false);
    expect(isCommandMenuKey(ev({ metaKey: true }), "other")).toBe(false);
    expect(isCommandMenuKey(ev({ ctrlKey: true, shiftKey: true, key: "K" }), "other")).toBe(false);
    let opened = 0;
    const e = ev({ ctrlKey: true });
    onCommandMenuKey(e, "other", () => void opened++);
    expect([opened, e.prevented()]).toEqual([1, true]);
    const plain = ev({ key: "j" });
    onCommandMenuKey(plain, "other", () => void opened++);
    expect([opened, plain.prevented()]).toEqual([1, false]);
  });

  it("lists only what the role may do, and nothing that approves or sends in the sample", () => {
    for (const role of ["owner", "admin", "member", "viewer"] as const) {
      for (const c of commandsFor(role, { mode: "connected" })) {
        expect(can(role, c.permission), `${role} ${c.id}`).not.toBe(false);
        expect(typeof c.href === "string" || typeof c.run === "string", c.id).toBe(true);
      }
    }
    expect(commandsFor("owner", { mode: "connected" }).some((c) => c.permission === "approve_sequence")).toBe(true);
    expect(commandsFor("viewer", { mode: "connected" }).filter((c) => /approve|send|settings/.test(c.permission))).toEqual([]);
    expect(commandsFor("owner", { mode: "sample" }).filter((c) => /approve|send|mailbox/.test(c.permission))).toEqual([]);
    expect(filterCommands(commandsFor("owner", { mode: "connected" }), "acc").map((c) => c.id)).toContain("go.accounts");
  });

  it("the sheet shows remapped and turned-off keys; ? in a text field types normally", () => {
    const defaults = { approve: "a", skip: "s" };
    expect(shortcutSheet({ enabled: true, keys: defaults, defaults })).toEqual([
      { action: "approve", key: "a", remapped: false },
      { action: "skip", key: "s", remapped: false },
    ]);
    expect(shortcutSheet({ enabled: true, keys: { approve: "y", skip: "s" }, defaults })[0]).toEqual({ action: "approve", key: "y", remapped: true });
    expect(shortcutSheet({ enabled: false, keys: defaults, defaults }).every((r) => r.key === null)).toBe(true);
    expect(isHelpKey({ key: "?", target: { tagName: "BODY" } })).toBe(true);
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT"]) expect(isHelpKey({ key: "?", target: { tagName } })).toBe(false);
    expect(isHelpKey({ key: "?", target: { tagName: "DIV", isContentEditable: true } })).toBe(false);
  });
});
