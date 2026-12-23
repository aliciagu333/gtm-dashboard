// D264: Today keeps saying "Finish setup" while the footer's legal details are missing
// (SCREENS_SPEC §1 item 2: every unfinished setup item that stops sending), and every setup
// tracker link points at something that exists.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { idem, ownerCtx } from "../support/stage";
import { pickTraction } from "@/lib/stage/actions";
import { saveLegalIdentity } from "@/lib/legal/identity";
import { listBlockers } from "@/lib/setup/blockers";
import { TRACKER_HREF } from "@/lib/setup/tracker";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("setup blockers (D264)", () => {
  it("keeps 'Finish setup' until the legal details are saved", async () => {
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    await pickTraction(db, ctx, { traction: "customers_1_30", idempotencyId: idem("stage") });
    const ids = async () => (await listBlockers(db!, { ws: ctx.ws, hasClaudeKey: true })).items.map((i) => i.id);
    expect(await ids()).toContain("setup");
    const saved = await saveLegalIdentity(db, ctx, {
      legalEntity: "NewCo Inc",
      postalAddress: "1 Main St, Austin TX",
      privacyUrl: "https://newco.example/privacy",
      retentionMonths: 12,
      idempotencyId: idem("legal"),
    });
    expect(saved.ok).toBe(true);
    expect(await ids()).not.toContain("setup");
  });

  it("points tracker links at places that exist", () => {
    expect(TRACKER_HREF.voice).toBe("/settings#voice-title");
    expect(TRACKER_HREF.claude_key).toBe("/settings#ai-key-h");
    expect(TRACKER_HREF.icp).toBe("/setup?step=step0");
  });
});
