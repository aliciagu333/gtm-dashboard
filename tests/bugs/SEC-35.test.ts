// SEC-35 (home BP-19, browser rewrite D545): repeated denied actions, Google or Gmail connect or
// disconnect, scope loss, export, restore, send-lock moves and workspace deletion are audited and
// raise an in-app and browser notification for the signed-in founder through BP-09's channel
// (notify-founder; never a body).
// API: @/lib/security/alerts
//   SECURITY_EVENTS: readonly kinds
//   installSecurityAlerts(db) -> uninstall()     (hooks the action wrapper's denials, @/lib/db/action onActionDenied)
//   recordSecurityEvent(db, ws, kind) -> void    (audit "security.<kind>" + one notification, kind "security", safety)
//   DENIAL_ALERT = { count: 20, windowMs: 60_000 }
import { afterEach, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { count, idem } from "../support/stage";
import { clearLearningProviders, learningWorkspace } from "../support/learning";
import { runAction } from "@/lib/db/action";
import { DENIAL_ALERT, SECURITY_EVENTS, installSecurityAlerts, recordSecurityEvent } from "@/lib/security/alerts";

let db: Db | null = null;
let uninstall: (() => void) | null = null;
afterEach(async () => {
  uninstall?.();
  uninstall = null;
  clearLearningProviders();
  await db?.close();
  db = null;
});

describe("SEC-35 security audit and alert", () => {
  it("20 denied wrapper calls in a minute: each is audited and the founder gets one security notification", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md SEC-35 "G 20 denied wrapper calls in 1 min and a disconnect; T an audit row and a notification row exist for the signed-in founder"
    db = await openMemoryDb();
    const { ctx, ws, notifier } = await learningWorkspace(db);
    uninstall = installSecurityAlerts(db);
    expect(DENIAL_ALERT).toEqual({ count: 20, windowMs: 60_000 });
    for (let i = 0; i < 19; i++) {
      const r = await runAction(db, { ...ctx, role: "viewer" }, { name: "lesson.keep", idempotencyId: idem("deny"), run: async () => null });
      expect(r.ok).toBe(false);
    }
    expect(await count(db, "select 1 from audit_log where action = 'action.denied'")).toBe(19);
    expect((await notifier.unread(ws)).length).toBe(0);
    await runAction(db, { ...ctx, role: "viewer" }, { name: "lesson.keep", idempotencyId: idem("deny"), run: async () => null });
    await runAction(db, { ...ctx, role: "viewer" }, { name: "lesson.keep", idempotencyId: idem("deny"), run: async () => null });
    expect(await count(db, "select 1 from audit_log where action = 'action.denied'")).toBe(21);
    const told = (await notifier.unread(ws)).filter((n) => n.kind === "security");
    expect(told.length).toBe(1); // one alert per burst, not one per denial
    expect(told[0].safety).toBe(true);
    expect(told[0].body ?? "").toBe("");
  });

  it("a Gmail disconnect is audited and raises a notification", async () => {
    db = await openMemoryDb();
    const { ws, notifier } = await learningWorkspace(db);
    await recordSecurityEvent(db, ws, "gmail.disconnect");
    expect(await count(db, "select 1 from audit_log where action = 'security.gmail.disconnect'")).toBe(1);
    const told = await notifier.unread(ws);
    expect(told.length).toBe(1);
    expect(told[0].kind).toBe("security");
  });

  it("covers every event the register names", () => {
    for (const k of [
      "google.connect",
      "google.disconnect",
      "gmail.connect",
      "gmail.disconnect",
      "gmail.scope_lost",
      "data.export",
      "backup.restore",
      "send_lock.move",
      "workspace.delete",
    ])
      expect(SECURITY_EVENTS).toContain(k);
  });

  it("the audit row is written even when the notification channel is not built yet", async () => {
    db = await openMemoryDb();
    const { ws } = await learningWorkspace(db);
    clearLearningProviders();
    await recordSecurityEvent(db, ws, "data.export");
    expect(await count(db, "select 1 from audit_log where action = 'security.data.export'")).toBe(1);
  });
});
