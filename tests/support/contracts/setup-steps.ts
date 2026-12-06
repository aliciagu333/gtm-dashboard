// CT-1/setup-steps (D172): an in-memory fake of the setup wizard's step registry and the
// conformance suite that the fake now, and BP-04a's real registry later, must both pass.
import { describe, it, expect } from "vitest";
import type { SetupStepContext, SetupStepDef, SetupStepRegistry } from "../../../src/lib/contracts/setup-steps";

export function createFakeSetupRegistry(): SetupStepRegistry {
  const all: SetupStepDef[] = [];
  const sorted = () => [...all].sort((a, b) => a.order - b.order);
  return {
    register(step) {
      if (all.some((s) => s.id === step.id)) throw new Error(`setup step ${step.id} is already registered`);
      if (all.some((s) => s.order === step.order)) throw new Error(`setup step order ${step.order} is taken`);
      all.push(step);
    },
    steps: () => sorted(),
    async resumeAt(ctx) {
      for (const s of sorted()) if (!(await s.isDone(ctx))) return s;
      return null;
    },
  };
}

/** A step whose done state is read from a set the test controls (as saved answers would be). */
function step(id: string, order: number, done: Set<string>): SetupStepDef {
  return { id, order, home: "BP-04a", isDone: async (ctx: SetupStepContext) => done.has(`${ctx.ws}:${id}`) };
}

/** Registers the CT-1/setup-steps conformance tests; `make` returns a fresh, empty registry. */
export function setupStepsConformance(label: string, make: () => Promise<SetupStepRegistry>): void {
  describe(`CT-1 setup-steps contract: ${label}`, () => {
    const ctx = { ws: "ws_1" };

    it("steps come back in order, whatever order later prompts register them in", async () => {
      const r = await make();
      const done = new Set<string>();
      r.register(step("booking", 90, done));
      r.register(step("company", 20, done));
      r.register(step("stage", 30, done));
      expect(r.steps().map((s) => s.id)).toEqual(["company", "stage", "booking"]);
    });

    it("a second step with the same id or the same order is refused", async () => {
      const r = await make();
      const done = new Set<string>();
      r.register(step("company", 20, done));
      expect(() => r.register(step("company", 25, done))).toThrow();
      expect(() => r.register(step("stage", 20, done))).toThrow();
      expect(r.steps()).toHaveLength(1);
    });

    it("setup resumes at the first unfinished step, from saved answers only, and is null when done", async () => {
      const r = await make();
      const done = new Set<string>();
      r.register(step("company", 20, done));
      r.register(step("stage", 30, done));
      r.register(step("step0", 40, done));
      expect((await r.resumeAt(ctx))?.id).toBe("company");
      done.add("ws_1:company");
      done.add("ws_1:step0");
      expect((await r.resumeAt(ctx))?.id).toBe("stage");
      expect((await r.resumeAt(ctx))?.id).toBe("stage"); // asking again changes nothing (UI-91)
      done.add("ws_1:stage");
      expect(await r.resumeAt(ctx)).toBeNull();
      expect(await r.resumeAt({ ws: "ws_2" })).toMatchObject({ id: "company" });
    });

    it("an empty registry has nothing to resume", async () => {
      const r = await make();
      expect(r.steps()).toEqual([]);
      expect(await r.resumeAt(ctx)).toBeNull();
    });
  });
}
