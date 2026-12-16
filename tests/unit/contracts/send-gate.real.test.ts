// CT-W/send-gate (D203): BP-12a's real send gate (src/lib/send/gate.ts) passes the same
// conformance suite as the fake. The suite scripts each check's answer, so the real adapter runs
// over the real runGate with scripted readers; a second block runs the real provider on PGlite.
import { describe, it, expect, afterEach } from "vitest";
import { sendGateConformance } from "../../support/contracts/wave";
import { gateWorld, setCount, TODAY, type GateWorld } from "../../support/gate";
import { GATE_ORDER, createSendGate, createSendGateProvider, type CheckOutcome, type GateChecks } from "@/lib/send/gate";

sendGateConformance("real gate adapter (BP-12a)", async (o) =>
  createSendGate({
    async checksFor() {
      const answer = (c: (typeof GATE_ORDER)[number]): CheckOutcome => {
        const r = o.outcomes?.[c] ?? "pass";
        return r === "pass" ? { pass: true } : r === "fail" ? { pass: false } : { pass: "unknown" };
      };
      return Object.fromEntries(GATE_ORDER.map((c) => [c, () => answer(c)])) as GateChecks;
    },
    async capLeft() {
      return o.capLeft ?? 10;
    },
  }),
);

describe("CT-W send-gate: the real provider on PGlite", () => {
  let w: GateWorld | null = null;
  afterEach(async () => {
    await w?.rig.db.close();
    w = null;
  });

  it("passes the passing world, and holds everything with no database or no gate deps (fail closed)", async () => {
    w = await gateWorld();
    const x = w;
    const real = createSendGateProvider({
      db: () => x.rig.db,
      deps: () => x.deps(),
    });
    expect(await real.canSend(x.rig.ws, { stepId: x.o.steps[0].id })).toEqual({
      ok: true,
    });
    for (const gate of [
      createSendGateProvider({ db: () => null, deps: () => x.deps() }),
      createSendGateProvider({ db: () => x.rig.db, deps: () => null }),
    ]) {
      expect(await gate.canSend(x.rig.ws, { stepId: x.o.steps[0].id })).toMatchObject({ ok: false, unknown: true });
      expect(await gate.capLeftToday(x.rig.ws)).toBe(0);
    }
  });

  it("a step from another workspace is held, unknown", async () => {
    w = await gateWorld();
    const x = w;
    const real = createSendGateProvider({
      db: () => x.rig.db,
      deps: () => x.deps(),
    });
    expect(
      await real.canSend(globalThis.crypto.randomUUID(), {
        stepId: x.o.steps[0].id,
      }),
    ).toMatchObject({ ok: false, unknown: true });
  });

  it("cap left today is the mailbox's room under the ramp and its domain, never below 0", async () => {
    w = await gateWorld();
    const x = w;
    const real = createSendGateProvider({
      db: () => x.rig.db,
      deps: () => x.deps(),
    });
    expect(await real.capLeftToday(x.rig.ws, x.rig.mailboxId)).toBe(10);
    await setCount(x.rig, "mailbox", x.rig.mailboxId, TODAY, 7);
    expect(await real.capLeftToday(x.rig.ws)).toBe(3);
    await setCount(x.rig, "domain", "example.com", TODAY, 29);
    expect(await real.capLeftToday(x.rig.ws, x.rig.mailboxId)).toBe(1);
    await setCount(x.rig, "mailbox", x.rig.mailboxId, TODAY, 12);
    expect(await real.capLeftToday(x.rig.ws, x.rig.mailboxId)).toBe(0);
  });
});
