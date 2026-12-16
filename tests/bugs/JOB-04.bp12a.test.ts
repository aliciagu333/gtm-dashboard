// JOB-04 (home BP-12a, also BP-03a): the send key is deterministic (approval content hash +
// step number), never random, so two passes for one step meet at one outbox row.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, type GateWorld } from "../support/gate";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { sendStep } from "@/lib/send/dispatch";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("JOB-04 no random idempotency keys on the send path", () => {
  it("dispatch and caps never build a key from randomUUID or Math.random", () => {
    for (const f of ["src/lib/send/dispatch.ts", "src/lib/send/caps.ts", "src/lib/send/gate.ts"]) {
      const src = readFileSync(path.join(ROOT, f), "utf8");
      expect({ f, random: /randomUUID|Math\.random/.exec(src)?.[0] ?? null }).toEqual({ f, random: null });
    }
  });

  it("the send key of a step is the same on every pass and ends with its step number", async () => {
    w = await gateWorld();
    w.rig.fake.failNext("messages.send", { kind: "throw" });
    await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps());
    const k1 = (await w.rig.db.query<{ k: string }>("select send_key as k from sends where step_id = $1", [w.o.steps[0].id])).rows[0].k;
    expect(k1.endsWith(String(w.o.steps[0].stepNo))).toBe(true);
    await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps());
    const keys = await w.rig.db.query<{ k: string }>("select send_key as k from sends where step_id = $1", [w.o.steps[0].id]);
    expect(keys.rows.map((r) => r.k)).toEqual([k1]);
  });
});
