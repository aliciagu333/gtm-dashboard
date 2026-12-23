// BP-04b tests-first (tests-ahead draft): plain-language mode (F-S9-09, D111), the agent card
// (F-S1-07) and the Blockers panel (GC-A7 shown; enforced in BP-12a).
//
// Module API these tests fix:
//   @/lib/stage/actions     setPlainLanguage(db, ctx, { on, idempotencyId }), markAgentCardSeen(db, ctx, { idempotencyId })
//   @/lib/ui/plain-language readPlainLanguage(db, ws) -> boolean (the signed-in Owner's user_settings row)
//   @/lib/setup/agent-card  AGENT_CARD = { does: string[]; never: string[] }, AI_WRONG_NOTE: string
//   @/lib/setup/blockers    listBlockers(db, { ws, hasClaudeKey }) ->
//                             { heading: "Nothing can send yet" | null, items: { id, label, status, action }[] }
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { auditRows, count, idem, ownerCtx } from "../support/stage";
import { term } from "@/lib/ui/terms";
import { pickTraction, setPlainLanguage, markAgentCardSeen } from "@/lib/stage/actions";
import { readPlainLanguage } from "@/lib/ui/plain-language";
import { AGENT_CARD, AI_WRONG_NOTE } from "@/lib/setup/agent-card";
import { listBlockers } from "@/lib/setup/blockers";
import { saveLegalIdentity } from "@/lib/legal/identity";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

async function withProfile(d: Db, offering: "product" | "services"): Promise<void> {
  // BP-04a's confirmed product profile (D167: offering kind product / services).
  await d.safeWrite(idem("profile"), async (tx) => {
    await tx.query(
      "update workspaces set product_profile = jsonb_build_object('product', 'Docs search', 'customer', 'Support teams', 'value', 'Faster answers', 'offering_kind', $1::text, 'confirmed_at', '2026-12-01T00:00:00Z')",
      [offering],
    );
  });
}

describe("BP-04b plain-language mode (acceptance 6, F-S9-09, D111)", () => {
  it("'No customers yet' turns plain language on; the word list swaps 'sequence' for 'follow-up emails'", async () => {
    // ref: prompts/BP-04b-stage-pace-defaults.md acceptance 6; src/lib/ui/terms.ts PLAIN_TERMS
    // @spec: prompts/BP-04b-stage-pace-defaults.md
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    await withProfile(db, "product");
    await pickTraction(db, ctx, { traction: "no_customers", idempotencyId: idem("stage") });
    expect(await readPlainLanguage(db, ctx.ws)).toBe(true);
    expect(term("sequence", "plain")).toBe("follow-up emails");
  });

  it("a services founder gets plain language on by default whatever the traction answer", async () => {
    // ref: docs/DECISIONS.md D111 "on by default for 'No customers yet' and services founders"; D167 offering kind
    // @spec: docs/DECISIONS.md "No customers yet"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    await withProfile(db, "services");
    await pickTraction(db, ctx, { traction: "repeatable", idempotencyId: idem("stage") });
    expect(await readPlainLanguage(db, ctx.ws)).toBe(true);
  });

  it("a product founder with customers keeps plain language off by default", async () => {
    // ref: docs/DECISIONS.md D111 (default only for the two cases)
    // @spec: docs/DECISIONS.md "D111"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    await withProfile(db, "product");
    await pickTraction(db, ctx, { traction: "customers_1_30", idempotencyId: idem("stage") });
    expect(await readPlainLanguage(db, ctx.ws)).toBe(false);
  });

  it("the Settings switch saves the preference per user (user_settings), with an audit row, and back again", async () => {
    // ref: prompts/BP-04b SETTINGS.plain.toggle "Preference saved per user; audit row"
    // @spec: prompts/BP-04b-stage-pace-defaults.md "Preference saved per user; audit row"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    await pickTraction(db, ctx, { traction: "no_customers", idempotencyId: idem("stage") });
    const audit0 = await auditRows(db);
    expect((await setPlainLanguage(db, ctx, { on: false, idempotencyId: idem("plain") })).ok).toBe(true);
    expect(await readPlainLanguage(db, ctx.ws)).toBe(false);
    expect(await auditRows(db)).toBeGreaterThan(audit0);
    const row = await db.query<{ p: boolean }>("select plain_language as p from user_settings");
    expect(row.rows).toEqual([{ p: false }]);
    expect((await setPlainLanguage(db, ctx, { on: true, idempotencyId: idem("plain") })).ok).toBe(true);
    expect(await readPlainLanguage(db, ctx.ws)).toBe(true);
  });

  it("a founder's own choice is kept when they switch stage later (the default applies at setup only)", async () => {
    // ref: docs/design/FEATURES.md F-S9-09 "switch in Settings"; D111
    // @spec: docs/design/FEATURES.md "switch in Settings"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    await pickTraction(db, ctx, { traction: "no_customers", idempotencyId: idem("stage") });
    await setPlainLanguage(db, ctx, { on: false, idempotencyId: idem("plain") });
    const { switchStage } = await import("@/lib/stage/actions");
    await switchStage(db, ctx, { to: "seed", idempotencyId: idem("switch") });
    await switchStage(db, ctx, { to: "pre_seed", idempotencyId: idem("switch") });
    expect(await readPlainLanguage(db, ctx.ws)).toBe(false);
  });
});

describe("BP-04b agent card and the 'AI can be wrong' note (acceptance 4, F-S1-07)", () => {
  it("the card lists what the agent finds, drafts and prepares, and that it never sends without approval or on LinkedIn", () => {
    // ref: prompts/BP-04b-stage-pace-defaults.md acceptance 4; docs/design/FEATURES.md F-S1-07
    // @spec: prompts/BP-04b-stage-pace-defaults.md "F-S1-07"
    const does = AGENT_CARD.does.join("\n");
    expect(does).toMatch(/\bfinds?\b/i);
    expect(does).toMatch(/\bdrafts?\b/i);
    expect(does).toMatch(/\bprepares?\b/i);
    const never = AGENT_CARD.never.join("\n");
    expect(never).toMatch(/never sends? .*without your approval/i);
    expect(never).toMatch(/never sends? .*on LinkedIn/i);
    expect(never).toMatch(/you press Send/i);
  });

  it("the reusable note says AI can be wrong on facts", () => {
    // ref: docs/design/FEATURES.md F-S1-07 "standing 'AI can be wrong on facts' note"
    // @spec: docs/design/FEATURES.md "AI can be wrong on facts"
    expect(AI_WRONG_NOTE).toMatch(/AI can be wrong on facts/i);
  });

  it("'Got it' saves the seen flag once; a replay writes nothing more", async () => {
    // ref: prompts/BP-04b SETUP.agentcard.ok "Seen flag saved"
    // @spec: prompts/BP-04b-stage-pace-defaults.md "Seen flag saved"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    const id = idem("card");
    expect((await markAgentCardSeen(db, ctx, { idempotencyId: id })).ok).toBe(true);
    const seen = await db.query<{ s: unknown }>("select agent_card_seen_at as s from memberships where role = 'owner'");
    expect(seen.rows[0].s).not.toBeNull();
    const audit1 = await auditRows(db);
    await markAgentCardSeen(db, ctx, { idempotencyId: id });
    expect(await auditRows(db)).toBe(audit1);
  });
});

describe("BP-04b Blockers panel (acceptance 7, GC-A7 shown)", () => {
  it("no Gmail, no Claude key, no verified backup: 'Nothing can send yet' lists each with a status and one action", async () => {
    // ref: prompts/BP-04b-stage-pace-defaults.md acceptance 7 and scope "Connect Gmail · Not done · Connect" …
    // @spec: prompts/BP-04b-stage-pace-defaults.md "Connect Gmail · Not done · Connect"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    await pickTraction(db, ctx, { traction: "customers_1_30", idempotencyId: idem("stage") });
    const b = await listBlockers(db, { ws: ctx.ws, hasClaudeKey: false });
    expect(b.heading).toBe("Nothing can send yet");
    const byId = Object.fromEntries(b.items.map((i) => [i.id, i]));
    expect(byId.gmail).toMatchObject({ label: "Connect Gmail", status: "Not done", action: "Connect" });
    expect(byId.claude_key).toMatchObject({ label: "Add your Claude key", status: "Not done", action: "Add key" });
    expect(byId.backup).toMatchObject({ label: "Backups", status: "Not verified", action: "Fix" });
    for (const i of b.items) expect(typeof i.action).toBe("string");
  });

  it("a saved key and a verified backup drop their rows; Gmail still blocks", async () => {
    // ref: prompts/BP-04b "Blockers tell the founder, in plain words, everything that stops sending"
    // @spec: prompts/BP-04b-stage-pace-defaults.md "Blockers tell the founder, in plain words, everything that stops sending"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    await pickTraction(db, ctx, { traction: "customers_1_30", idempotencyId: idem("stage") });
    // D269: the footer's legal details are a setup step that stops sending, so they are saved here.
    await saveLegalIdentity(db, ctx, {
      legalEntity: "NewCo Inc",
      postalAddress: "1 Main St, Austin TX",
      privacyUrl: "https://newco.example/privacy",
      retentionMonths: 12,
      idempotencyId: idem("legal"),
    });
    await db.writeInfra(idem("bk"), async (tx) => {
      await tx.query(
        "insert into backups (backup_id, change_counter, device_id, checksum, verified_at) values ('b1', 1, 'd1', 'x', '2026-12-06T10:00:00Z')",
      );
    });
    const b = await listBlockers(db, { ws: ctx.ws, hasClaudeKey: true });
    expect(b.items.map((i) => i.id)).toEqual(["gmail"]);
    expect(b.heading).toBe("Nothing can send yet");
  });

  it("an existing workspace that never chose a stage shows 'Finish setup', never a default stage (DB-102 backfill)", async () => {
    // ref: prompts/BP-04b-stage-pace-defaults.md "an existing workspace without a stage shows 'Finish setup' and a blocker"
    // @spec: prompts/BP-04b-stage-pace-defaults.md "Finish setup"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    const b = await listBlockers(db, { ws: ctx.ws, hasClaudeKey: true });
    expect(b.items.find((i) => i.id === "setup")).toMatchObject({ label: "Finish setup" });
    const w = await db.query<{ s: unknown }>("select current_stage as s from workspaces where id = $1", [ctx.ws]);
    expect(w.rows[0].s).toBeNull();
    expect(await count(db, "select 1 from agent_configs")).toBe(0);
  });

  it("listing blockers is read-only", async () => {
    // ref: docs/spec/BUG_PREVENTION.md UI-28 (a GET/render never causes a side effect)
    // @spec: docs/spec/BUG_PREVENTION.md "UI-28"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    const cc = await db.changeCounter();
    await listBlockers(db, { ws: ctx.ws, hasClaudeKey: false });
    expect(await db.changeCounter()).toBe(cc);
  });
});
