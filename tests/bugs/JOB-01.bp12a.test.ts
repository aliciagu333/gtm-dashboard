// JOB-01 (home BP-12a, also BP-03a): a database write failing after Gmail's 200 does not lead
// to a second send; the reconcile fixes the row from the Sent folder.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, MIN, type GateWorld } from "../support/gate";
import { sendStep } from "@/lib/send/dispatch";
import { reapStaleSending, reconcileSends } from "@/lib/send/outbox";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("JOB-01 retry does not rerun the send", () => {
  it("the save after Gmail accepted fails; later passes call Gmail no more and reconcile marks it sent", async () => {
    w = await gateWorld();
    await w.rig.db.raw.query(`
      create function _boom() returns trigger language plpgsql as $fn$ begin
        if new.status = 'sent' then raise exception 'disk full'; end if; return new; end $fn$`);
    await w.rig.db.raw.query("create trigger boom before update on sends for each row execute function _boom()");
    await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps()).catch(() => undefined);
    await w.rig.db.raw.query("drop trigger boom on sends");
    await w.rig.db.raw.query("drop function _boom()");
    expect(w.rig.fake.sendCount()).toBe(1);
    for (let i = 0; i < 3; i++) await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps()).catch(() => undefined);
    expect(w.rig.fake.sendCount()).toBe(1);
    await reapStaleSending(w.rig.db, { currentSessionId: null, nowMs: w.rig.clock.now + 11 * MIN });
    await reconcileSends(w.rig.db, w.rig.gmail, { nowMs: w.rig.clock.now + 12 * MIN });
    const r = await w.rig.db.query<{ status: string }>("select status from sends where step_id = $1", [w.o.steps[0].id]);
    expect(r.rows[0].status).toBe("sent");
    expect(w.rig.fake.sendCount()).toBe(1);
  });
});
