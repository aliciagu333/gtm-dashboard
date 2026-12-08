// BP-08 parts that need no BP-07 tables: key settings, the nudge's seen flag and today's send cap
// (the same assertions as tests/acceptance/bp-08-deck.test.ts, runnable before BP-07 merges).
import { describe, expect, it } from "vitest";
import { openMemoryDb } from "../support/db";
import { saveKeySettings, getKeySettings } from "@/lib/queue/key-settings";
import { dismissNudge, nudgeSeenUntil } from "@/lib/queue/nudge";
import { sendCapLeftToday } from "@/lib/queue/cap";

const T0 = Date.parse("2026-12-10T17:00:00Z");

describe("BP-08 settings and sources", () => {
  it("keys, nudge and cap", async () => {
    const db = await openMemoryDb();
    try {
      const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
      const ctx = { role: "owner" as const, ws, actorId: null };
      expect((await saveKeySettings(db, ctx, { enabled: true, remap: { skip: "x" } })).ok).toBe(true);
      expect((await getKeySettings(db, ws)).keys.skip).toBe("x");
      const clash = await saveKeySettings(db, ctx, { enabled: true, remap: { later: "a" } });
      expect(clash).toMatchObject({ ok: false, message: "Already used for Approve" });
      expect((await saveKeySettings(db, ctx, { enabled: false, remap: {} })).ok).toBe(true);
      expect((await getKeySettings(db, ws)).enabled).toBe(false);
      expect((await saveKeySettings(db, { ...ctx, role: "member" }, { enabled: true, remap: {} })).ok).toBe(false);

      expect(await nudgeSeenUntil(db, ws)).toBeNull();
      await dismissNudge(db, ctx, { nowMs: T0 });
      expect(await nudgeSeenUntil(db, ws)).toBe(T0 + 14 * 86_400_000);

      expect(await sendCapLeftToday(db, ws, { nowMs: T0, zone: "America/Los_Angeles" })).toBe(10);
    } finally {
      await db.close();
    }
  });
});
