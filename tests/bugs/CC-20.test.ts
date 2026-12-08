// CC-20 (home BP-12a): every gate input fails closed. A check that throws or answers unknown
// blocks with that check's reason; a missing database row the gate needs blocks too.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, FOUNDER_DOMAIN, type GateWorld } from "../support/gate";
import { GATE_ORDER, GATE_REASONS, runGate, canSend, type GateCheck } from "@/lib/send/gate";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

const pass = () => ({ pass: true as const });

describe("CC-20 the gate fails closed", () => {
  for (const check of ["operator", "kill_switch", "pauses", "sending_device", "owner", "approval", "suppression", "account_stopped", "reply_check_open", "reply_capture", "legal_footer", "email_valid", "region", "domain", "cap", "send_window"] as const) {
    it(`${check} throwing blocks with its own reason`, async () => {
      const checks = Object.fromEntries(GATE_ORDER.map((c) => [c, pass])) as Record<GateCheck, () => { pass: true }>;
      const r = await runGate({ ...checks, [check]: () => Promise.reject(new Error("timeout")) });
      expect(r).toEqual({ ok: false, check, reason: GATE_REASONS[check], unknown: true });
    });
  }

  it("the check list is exhaustive: 17 checks (16 + BP-13 restore_hold, D472), each with a plain reason", () => {
    expect(GATE_ORDER.length).toBe(17);
    for (const c of GATE_ORDER) expect(GATE_REASONS[c].length).toBeGreaterThan(0);
  });

  it("a missing reply-check row blocks at reply capture, not passes", async () => {
    w = await gateWorld();
    await w.rig.db.raw.query("delete from reply_checks");
    await w.rig.db.raw.query("update mailboxes set last_check_ok_at = null, first_full_check_at = null");
    expect(await canSend(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ ok: false, check: "reply_capture" });
  });

  it("a missing sending_domains row blocks at the domain check, not passes", async () => {
    w = await gateWorld();
    await w.rig.db.raw.query("delete from sending_domains");
    expect(await canSend(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ ok: false, check: "domain" });
  });

  it("a domain record whose DNS lookup timed out (unknown) blocks", async () => {
    w = await gateWorld();
    await w.rig.db.raw.query("update sending_domains set dmarc = 'unknown' where domain = $1", [FOUNDER_DOMAIN]);
    expect(await canSend(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ ok: false, check: "domain" });
  });

  it("no token blocks at the device check", async () => {
    w = await gateWorld();
    expect(await canSend(w.rig.db, { stepId: w.o.steps[0].id }, w.deps({ token: null }))).toMatchObject({ ok: false });
  });
});
