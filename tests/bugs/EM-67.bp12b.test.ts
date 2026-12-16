// EM-67 re-test for BP-12b (home BP-13): the final message for a Canadian recipient carries the
// sender's name, postal address, a contact and the unsubscribe link; for the EU, the notice says
// where the address came from.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, FOUNDER, type GateWorld } from "../support/sched";
import { LEGAL } from "../support/outreach";
import { buildStepMessage, decodeTextPart } from "@/lib/send/message";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("EM-67 region content in the built message", () => {
  it("ca: name, postal address, contact and unsubscribe; eu: the data source is named", async () => {
    w = await zoneWorld("America/Toronto", null, { people: [{ email: "dana@example.com", timeZone: "America/Toronto", region: "ca" }] });
    const ca = await buildStepMessage(w.rig.db, { stepId: w.o.steps[0].id, nowMs: w.rig.clock.now });
    expect(ca.ok).toBe(true);
    if (ca.ok) {
      const t = decodeTextPart(ca.raw);
      expect(t).toContain(LEGAL.legalEntity);
      expect(t).toContain(LEGAL.postalAddress);
      expect(t).toMatch(/unsubscribe/i);
      expect(t).toContain(FOUNDER);
    }
    await w.rig.db.raw.query("update people set region = 'eu', time_zone = 'Europe/Berlin' where id = $1", [w.o.people[0].id]);
    const eu = await buildStepMessage(w.rig.db, { stepId: w.o.steps[0].id, nowMs: w.rig.clock.now });
    expect(eu.ok).toBe(true);
    if (eu.ok) expect(decodeTextPart(eu.raw)).toMatch(/found your (address|email)|source/i);
  });
});
