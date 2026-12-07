// EM-67 (BP-13 home, also BP-11, BP-12b): region legal content and timing. Built on BP-11's
// region table and opt-out footer (@/lib/compliance/region regionNotice, @/lib/compliance/optout
// optOutFooter / unsubscribeMailto, tests-ahead/bp-11). The Canadian copied-email content (name,
// postal address, contact, link) is proven end to end by tests/bugs/EM-67.bp11.test.ts; this home
// test adds the timing (nothing expires) and the strictest-region rule.
import { describe, expect, it, afterEach } from "vitest";
import { regionNotice } from "@/lib/compliance/region";
import { optOutFooter, unsubscribeMailto, OPT_OUT_LINE } from "@/lib/compliance/optout";
import { handleReplyText } from "@/lib/optout/inbound";
import { createSuppressionChecker } from "@/lib/suppression/check";
import { openMemoryDb, type Db } from "../support/db";
import { DAY, FOUNDER, T0, seedPerson } from "../support/optout";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("EM-67 region legal content", () => {
  it("every footer carries the contact address, the mailto unsubscribe and the STOP line (ca needs all three)", () => {
    const f = optOutFooter(FOUNDER);
    expect(f).toContain(FOUNDER);
    expect(f).toContain(unsubscribeMailto(FOUNDER));
    expect(f).toContain(OPT_OUT_LINE);
  });
  it("eu and uk notices name where the data came from; us has none; other and unknown get the strictest (EU) notice", () => {
    expect(regionNotice("eu")).toMatch(/public|source|where we found/i);
    expect(regionNotice("uk")).toMatch(/public|source|where we found/i);
    expect(regionNotice("us")).toBeNull();
    expect(regionNotice("other")).toBe(regionNotice("eu"));
    expect(regionNotice("unknown")).toBe(regionNotice("eu"));
  });
  it("an unsubscribe 61 days after the email still suppresses (nothing expires, CASL ≥60 days)", async () => {
    const d = (db = await openMemoryDb());
    const p = await seedPerson(d);
    const r = await handleReplyText(d, p.ws, { personId: p.personId, channel: "email", subject: "unsubscribe", text: "", receivedAtMs: T0 + 61 * DAY });
    expect(r.suppressed).toBe(true);
    expect(await createSuppressionChecker(d).isSuppressed(p.ws, { email: p.email })).toBe(true);
  });
});
