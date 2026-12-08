// EM-04 (home BP-12a): Gmail counts a rolling 24 h, not our calendar day. 30 sends at 23:00
// keep the mailbox blocked after midnight until 24 h after each send.
//   @/lib/send/caps  withinRolling24h(sentAtMs: number[], nowMs, cap) -> boolean
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, setCount, setRamp, TODAY, HOUR, MIN, type GateWorld } from "../support/gate";
import { withinRolling24h, reserveSlot } from "@/lib/send/caps";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

// 23:00 on 2026-12-07 in Los Angeles.
const ELEVEN_PM = Date.parse("2026-12-08T07:00:00.000Z");

describe("EM-04 the cap respects Gmail's rolling 24 hours", () => {
  it("pure: 30 sends at 23:00 block until 24 h after them, not until midnight", () => {
    const sent = Array.from({ length: 30 }, (_, i) => ELEVEN_PM + i * 1000);
    expect(withinRolling24h(sent, ELEVEN_PM + 90 * MIN, 30)).toBe(false); // 00:30 next day
    expect(withinRolling24h(sent, ELEVEN_PM + 23 * HOUR, 30)).toBe(false);
    expect(withinRolling24h(sent, ELEVEN_PM + 24 * HOUR + 1000, 30)).toBe(true); // the first one has aged out
    expect(withinRolling24h(sent.slice(0, 29), ELEVEN_PM + HOUR, 30)).toBe(true);
  });

  it("database: after midnight the new day's counter is empty, but the reservation is still refused", async () => {
    w = await gateWorld();
    await setRamp(w.rig, 12);
    for (let i = 0; i < 30; i++) {
      await w.rig.db.raw.query(
        `insert into sends (workspace_id, mailbox_id, kind, status, send_key, message_id, recipient, sent_at, attempted_at)
         values ($1, $2, 'first_touch', 'sent', $3, $4, 'dana@example.com', to_timestamp($5::double precision / 1000), to_timestamp($5::double precision / 1000))`,
        [w.rig.ws, w.rig.mailboxId, `late:${i}`, `<late-${i}@example.com>`, ELEVEN_PM + i * 1000],
      );
    }
    await setCount(w.rig, "mailbox", w.rig.mailboxId, TODAY, 30);
    const r = await reserveSlot(w.rig.db, { mailboxId: w.rig.mailboxId, nowMs: ELEVEN_PM + 90 * MIN });
    expect(r).toMatchObject({ ok: false, scope: "mailbox" });
    const later = await reserveSlot(w.rig.db, { mailboxId: w.rig.mailboxId, nowMs: ELEVEN_PM + 24 * HOUR + 60_000 });
    expect(later.ok).toBe(true);
  });
});
