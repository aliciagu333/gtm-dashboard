// EM-45 (BP-13 home, also BP-15): an opt-out reply is caught by the code keyword net even when
// triage fails or labels it something else. The same net runs on pasted LinkedIn replies (D470).
import { describe, expect, it, afterEach } from "vitest";
import { optOutNet } from "@/lib/compliance/optout";
import { handleReplyText } from "@/lib/optout/inbound";
import { createSuppressionChecker } from "@/lib/suppression/check";
import { openMemoryDb, type Db } from "../support/db";
import { T0, seedPerson } from "../support/optout";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("EM-45 opt-out via reply never missed", () => {
  it("the net flags opt-outs, not-interested and wrong person; a neutral reply flags nothing", () => {
    for (const t of ["take me off your list", "Please remove me", "unsubscribe", "STOP", "Do not contact me again", "opt out"]) {
      expect(optOutNet(t).optOut, t).toBe(true);
    }
    expect(optOutNet("Thanks, but we're not interested.").notInterested).toBe(true);
    expect(optOutNet("I'm not the right person for this, try our ops lead.").wrongPerson).toBe(true);
    expect(optOutNet("Sounds good, Tuesday at 10 works.")).toEqual({ optOut: false, notInterested: false, wrongPerson: false });
  });

  it("fixture 'take me off your list' → suppressed, with no model call involved", async () => {
    const d = (db = await openMemoryDb());
    const p = await seedPerson(d);
    const r = await handleReplyText(d, p.ws, { personId: p.personId, channel: "email", text: "Hi — take me off your list.", receivedAtMs: T0 });
    expect(r.suppressed).toBe(true);
    expect(await createSuppressionChecker(d).isSuppressed(p.ws, { email: p.email })).toBe(true);
  });
});
