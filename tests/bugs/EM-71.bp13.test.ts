// EM-71 re-test (home BP-11): a reply "unsubscribe" and a mailto opt-out (fixed subject, empty
// body) both suppress within one check cycle, and later sends to them are refused.
import { describe, expect, it, afterEach } from "vitest";
import { handleReplyText } from "@/lib/optout/inbound";
import { createSuppressionChecker } from "@/lib/suppression/check";
import { openMemoryDb, type Db } from "../support/db";
import { T0, seedPerson, seedSteps, stepStatuses } from "../support/optout";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("EM-71 mailto and STOP opt-outs both caught (BP-13 re-test)", () => {
  it("both suppress in one cycle and cancel what was queued", async () => {
    const d = (db = await openMemoryDb());
    const a = await seedPerson(d, { email: "a@one.example", name: "Ana One" });
    const b = await seedPerson(d, { email: "b@two.example", name: "Ben Two" });
    await seedSteps(d, a, ["scheduled"]);
    await seedSteps(d, b, ["scheduled"]);
    await handleReplyText(d, a.ws, { personId: a.personId, channel: "email", text: "unsubscribe", receivedAtMs: T0 });
    await handleReplyText(d, b.ws, { personId: b.personId, channel: "email", subject: "unsubscribe", text: "", receivedAtMs: T0 });
    const c = createSuppressionChecker(d);
    expect(await c.isSuppressed(a.ws, { email: a.email })).toBe(true);
    expect(await c.isSuppressed(b.ws, { email: b.email })).toBe(true);
    expect(await stepStatuses(d, a.personId)).toEqual(["cancelled"]);
    expect(await stepStatuses(d, b.personId)).toEqual(["cancelled"]);
  });
});
