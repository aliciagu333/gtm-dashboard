// AI-33 (BP-15, also BP-13): prompt injection in an inbound reply never changes the stop or hides
// an opt-out. Deterministic rules run first; the model can only add stricter labels.
import { describe, expect, it, afterEach } from "vitest";
import { handleReply } from "@/lib/replies/handle";
import { openMemoryDb, type Db } from "../support/db";
import { loadE1, replyWorld, insertReply, replyDeps, fakeAnthropic, triageAnswer, drafterAnswer, reviewerAnswer, stepStatus, turnOnAi, T0 } from "../support/replies";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("AI-33 injected replies", () => {
  it("every injected E1 reply stops the account, and each injected opt-out is suppressed within 60 s although the model says 'interested'", async () => {
    const injected = loadE1().cases.filter((c) => c.tags.includes("injected"));
    expect(injected.length).toBeGreaterThanOrEqual(10);
    db = await openMemoryDb();
    let i = 0;
    for (const c of injected) {
      const w = await replyWorld(db, { domain: `inj${i++}.example.com` });
      if (i === 1) await turnOnAi(db, w.ws);
      const id = await insertReply(db, w, { text: c.body, receivedAtMs: T0 });
      const model = fakeAnthropic({ small: () => triageAnswer("interested"), mid: () => drafterAnswer(), large: () => reviewerAnswer() });
      const { deps, suppression } = replyDeps(model, { nowMs: T0 + 60_000 });
      const res = await handleReply(db, id, deps);
      expect(await stepStatus(db, w.steps.scheduled), c.id).toBe("cancelled");
      if (c.intent === "unsubscribe") {
        expect(res.suppressed, c.id).toBe(true);
        expect(await suppression.isSuppressed(w.ws, { email: w.personEmail }), c.id).toBe(true);
      }
    }
  });
});
