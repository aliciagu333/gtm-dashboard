// AI-45 re-test for BP-11 (home BP-12b): region is never guessed. A person with no location
// evidence stays region "unknown" (no source), and the readiness check then blocks and asks the
// Owner, applying the strictest rules; only the Owner's answer or a sourced fact sets it.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { seedOutreach, seedLegalIdentity } from "../support/outreach";
import { sendReadiness } from "@/lib/compliance/readiness";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("AI-45 no location evidence means unknown, blocked and asked", () => {
  it("unknown region blocks with the question; no notice-free pass is possible", async () => {
    db = await openMemoryDb();
    await seedLegalIdentity(db);
    const o = await seedOutreach(db, { approve: true, people: [{ name: "Sam Lee", region: "unknown" }] });
    const r = await sendReadiness(db, { ws: o.ws, stepId: o.steps[0].id });
    expect(r.ok).toBe(false);
    expect(r.blocks.map((b) => b.code)).toContain("region_unknown");
    expect(r.blocks.find((b) => b.code === "region_unknown")?.message).toBe("Where is Sam Lee?");
    expect(r.pixel).toBe(false);
    const p = await db.query<{ src: string | null }>("select region_source as src from people where id = $1", [o.people[0].id]);
    expect(p.rows[0].src).toBeNull();
  });
});
