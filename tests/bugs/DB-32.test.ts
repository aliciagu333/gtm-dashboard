// DB-32 (home BP-12a): a reservation whose send never happened (tab crashed) is released by
// an idempotent sweeper after its TTL, so the cap and the ramp are not consumed by ghosts.
//   @/lib/send/caps  RESERVATION_TTL_MS; sweepReservations(db, { nowMs }) -> number released
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, setCount, getCount, TODAY, FOUNDER_DOMAIN, HOUR, type GateWorld } from "../support/gate";
import { sweepReservations, RESERVATION_TTL_MS } from "@/lib/send/caps";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("DB-32 a reservation without a send is released once", () => {
  it("after the TTL the sweeper gives the slot back exactly once, and a second sweep changes nothing", async () => {
    w = await gateWorld();
    const at = w.rig.clock.now;
    await w.rig.db.raw.query(
      `insert into sends (workspace_id, mailbox_id, step_id, kind, status, send_key, message_id, recipient, reserved_at)
       values ($1, $2, $3, 'first_touch', 'queued', 'crashed:1', '<crashed-1@example.com>', 'dana@example.com', to_timestamp($4::double precision / 1000))`,
      [w.rig.ws, w.rig.mailboxId, w.o.steps[0].id, at],
    );
    await setCount(w.rig, "mailbox", w.rig.mailboxId, TODAY, 1);
    await setCount(w.rig, "domain", FOUNDER_DOMAIN, TODAY, 1);

    expect(await sweepReservations(w.rig.db, { nowMs: at + RESERVATION_TTL_MS - 1 })).toBe(0);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(1);

    expect(await sweepReservations(w.rig.db, { nowMs: at + RESERVATION_TTL_MS + 1 })).toBe(1);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(0);
    expect(await getCount(w.rig, "domain", FOUNDER_DOMAIN, TODAY)).toBe(0);

    expect(await sweepReservations(w.rig.db, { nowMs: at + RESERVATION_TTL_MS + 2 })).toBe(0);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(0);
    const r = await w.rig.db.query<{ reserved_at: unknown }>("select reserved_at from sends where send_key = 'crashed:1'");
    expect(r.rows[0].reserved_at).toBeNull();
  });

  it("a sent email's slot is never swept", async () => {
    w = await gateWorld();
    const at = w.rig.clock.now;
    await w.rig.db.raw.query(
      `insert into sends (workspace_id, mailbox_id, step_id, kind, status, send_key, message_id, recipient, reserved_at, sent_at)
       values ($1, $2, $3, 'first_touch', 'sent', 'sent:1', '<sent-1@example.com>', 'dana@example.com', to_timestamp($4::double precision / 1000), to_timestamp($4::double precision / 1000))`,
      [w.rig.ws, w.rig.mailboxId, w.o.steps[0].id, at],
    );
    await setCount(w.rig, "mailbox", w.rig.mailboxId, TODAY, 1);
    expect(await sweepReservations(w.rig.db, { nowMs: at + RESERVATION_TTL_MS + HOUR })).toBe(0);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(1);
  });
});
