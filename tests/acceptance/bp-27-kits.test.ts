// BP-27 acceptance (tests-first, tests-ahead draft): later-stage kits (F-S6-01 Should, stages 3–9
// of MEETING_KIT_SPEC, handoff included, D601), the kit-stage keys and their one mapping table to
// the six deal stages, the founder's pick of the next meeting's kit stage (default: the stage after
// the last confirmed outcome), and the enterprise pack in the stage 3 and 7 kits (F-S6-05, D605).
//
// Module API these tests fix:
//   @/lib/meetings/kit-stages  KIT_STAGES (nine keys, in order), KIT_TO_DEAL_STAGE (key -> deal_stage),
//                              defaultKitStage(db, ws, accountId) -> key,
//                              pickKitStage(db, ctx, { meetingId, kitStage, idempotencyId }) -> ActionResult,
//                              meetingKitStage(db, ws, meetingId) -> key
//   @/lib/meetings/kit (BP-17) buildKit(db, ctx, { meetingId, kind, call, research, nowMs }) — `kind` now
//                              takes all nine keys (it took discovery / demo in BP-17); getKit(db, ws, meetingId)
//                              -> { kind, sections[{ key, items[{ text, claimIds }], emptyText }],
//                                   enterprisePack: null | { sections[...same shape] } }; NO_HISTORY
//   @/lib/kits/enterprise      isEnterpriseSeller(db, ws) -> boolean
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import {
  T0, DAY, KIT_KEYS, LATER_KITS, DEAL_STAGES, LATER_SECTIONS, PACK_SECTIONS, PACK_STAGES,
  agentCall, kitDeps, laterKitOutput, idem, setUpWorkspace, setSeller, seedAccount, seedMeeting, seedKitRow,
  seedConfirmedOutcome, seedClaim, count, type KitKey,
} from "../support/kit-extras";
import { KIT_STAGES, KIT_TO_DEAL_STAGE, defaultKitStage, pickKitStage, meetingKitStage } from "@/lib/meetings/kit-stages";
import { buildKit, getKit, NO_HISTORY } from "@/lib/meetings/kit";
import { isEnterpriseSeller } from "@/lib/kits/enterprise";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const research = async () => ({ ok: true as const, claims: [] });

async function kitFor(d: Db, stage: KitKey, o: { seller?: "enterprise" | "regulated" | "smb"; empty?: string[]; uncited?: string; domain?: string } = {}) {
  const ctx = await setUpWorkspace(d, { stage: "series_a_plus" });
  await setSeller(d, ctx.ws, o.seller ?? "smb");
  const domain = o.domain ?? `${stage.replace("_", "")}.example.com`;
  const accountId = await seedAccount(d, ctx.ws, domain, "opportunity");
  const meetingId = await seedMeeting(d, ctx.ws, accountId, { startsAtMs: T0 + DAY });
  const { claimId } = await seedClaim(d, ctx.ws, { domain, text: "Support team doubled this quarter" });
  expect((await pickKitStage(d, ctx, { meetingId, kitStage: stage, idempotencyId: idem("pick") })).ok).toBe(true);
  const pack = o.seller === "enterprise" || o.seller === "regulated";
  const { call } = agentCall({ meeting_kit: [laterKitOutput({ claimId, stage, empty: o.empty, uncited: o.uncited, pack })] });
  const r = await buildKit(d, ctx as never, { meetingId, kind: stage, ...kitDeps(call, research), nowMs: T0 });
  expect(r.ok).toBe(true);
  const kit = await getKit(d, ctx.ws, meetingId);
  if (!kit) throw new Error("the kit was not stored");
  return { ctx, accountId, meetingId, claimId, kit };
}

function expectFilledOrNoHistory(sections: Array<{ key: string; items: Array<{ text: string; claimIds: string[] }>; emptyText?: string | null }>) {
  for (const s of sections) {
    if (s.items.length === 0) expect(s.emptyText, s.key).toBe(NO_HISTORY);
    for (const it of s.items) expect(it.claimIds.length, `${s.key}: ${it.text}`).toBeGreaterThan(0);
  }
}

describe("kit-stage keys and the one mapping table (D601)", () => {
  // @spec: prompts/BP-27-kit-pipeline-extras.md "`meeting_kits.stage` takes the nine MEETING_KIT_SPEC keys (discovery, demo, technical_security, pilot, proposal, negotiation, procurement_legal, close, handoff) while `deals.stage` keeps its six board values, with the mapping in one code table (D601)"
  it("nine kit keys in MEETING_KIT_SPEC order; every key maps to one of the six deal stages, never lost, in board order", () => {
    expect([...KIT_STAGES]).toEqual([...KIT_KEYS]);
    expect(Object.keys(KIT_TO_DEAL_STAGE).sort()).toEqual([...KIT_KEYS].sort());
    const board = [...DEAL_STAGES];
    let last = 0;
    for (const k of KIT_KEYS) {
      const d = KIT_TO_DEAL_STAGE[k];
      expect(board, k).toContain(d);
      expect(d, k).not.toBe("lost");
      expect(board.indexOf(d), `${k} moves the board backwards`).toBeGreaterThanOrEqual(last);
      last = board.indexOf(d);
    }
    // Same name, same stage.
    expect(KIT_TO_DEAL_STAGE.discovery).toBe("discovery");
    expect(KIT_TO_DEAL_STAGE.proposal).toBe("proposal");
  });

  // @spec: prompts/BP-27-kit-pipeline-extras.md "the founder picks the next meeting's kit stage on the meeting (default: the stage after the last confirmed outcome)"
  it("default is the stage after the last confirmed outcome; discovery with no outcome; an unconfirmed outcome does not count", async () => {
    db = await openMemoryDb();
    const ctx = await setUpWorkspace(db);
    const acct = await seedAccount(db, ctx.ws, "brightwell.example.com", "opportunity");
    expect(await defaultKitStage(db, ctx.ws, acct)).toBe("discovery");
    const m1 = await seedMeeting(db, ctx.ws, acct, { startsAtMs: T0 - 20 * DAY });
    await seedKitRow(db, ctx.ws, m1, "discovery");
    await seedConfirmedOutcome(db, ctx.ws, m1, { atMs: T0 - 20 * DAY });
    const m2 = await seedMeeting(db, ctx.ws, acct, { startsAtMs: T0 - 10 * DAY });
    await seedKitRow(db, ctx.ws, m2, "demo");
    await seedConfirmedOutcome(db, ctx.ws, m2, { atMs: T0 - 10 * DAY });
    expect(await defaultKitStage(db, ctx.ws, acct)).toBe("technical_security");
    const m3 = await seedMeeting(db, ctx.ws, acct, { startsAtMs: T0 - 2 * DAY });
    await seedKitRow(db, ctx.ws, m3, "technical_security");
    await seedConfirmedOutcome(db, ctx.ws, m3, { atMs: T0 - 2 * DAY, confirmed: false });
    expect(await defaultKitStage(db, ctx.ws, acct)).toBe("technical_security");
  });

  // @spec: prompts/BP-27-kit-pipeline-extras.md "a deal that skips stages"
  it("the founder may pick any later stage (a deal that skips stages); handoff stays last; an unknown key is refused", async () => {
    db = await openMemoryDb();
    const ctx = await setUpWorkspace(db);
    const acct = await seedAccount(db, ctx.ws, "harbor.example.com", "opportunity");
    const m = await seedMeeting(db, ctx.ws, acct);
    const audit0 = await count(db, "select 1 from audit_log");
    expect((await pickKitStage(db, ctx, { meetingId: m, kitStage: "proposal", idempotencyId: idem("pick") })).ok).toBe(true);
    expect(await meetingKitStage(db, ctx.ws, m)).toBe("proposal");
    expect(await count(db, "select 1 from audit_log")).toBeGreaterThan(audit0);
    const bad = await pickKitStage(db, ctx, { meetingId: m, kitStage: "qualified" as never, idempotencyId: idem("pick") });
    expect(bad).toMatchObject({ ok: false, code: "invalid" });
    expect(await meetingKitStage(db, ctx.ws, m)).toBe("proposal");

    const done = await seedMeeting(db, ctx.ws, acct, { startsAtMs: T0 - DAY });
    await seedKitRow(db, ctx.ws, done, "handoff");
    await seedConfirmedOutcome(db, ctx.ws, done, { atMs: T0 - DAY });
    expect(await defaultKitStage(db, ctx.ws, acct)).toBe("handoff");
  });
});

describe("later-stage kits, handoff included (F-S6-01 Should)", () => {
  for (const stage of LATER_KITS) {
    // @spec: prompts/BP-27-kit-pipeline-extras.md "every later-stage kit, handoff included, has every section filled or says \"No history yet\" (F-S6-01)"
    it(`${stage}: kind is the stage, every MEETING_KIT_SPEC section present, filled with cited facts or "No history yet"`, async () => {
      db = await openMemoryDb();
      const { kit } = await kitFor(db, stage, { empty: ["proof"], uncited: "They are about to sign with a rival" });
      expect(kit.kind).toBe(stage);
      const keys = kit.sections.map((s: { key: string }) => s.key);
      for (const k of LATER_SECTIONS) expect(keys, `${stage} section ${k}`).toContain(k);
      expectFilledOrNoHistory(kit.sections);
      expect(kit.sections.find((s: { key: string }) => s.key === "proof")?.emptyText).toBe("No history yet");
      expect(JSON.stringify(kit.sections)).not.toContain("about to sign with a rival");
    });
  }
});

describe("enterprise packs (F-S6-05, D605)", () => {
  for (const stage of PACK_STAGES) {
    // @spec: prompts/BP-27-kit-pipeline-extras.md "Given stage 3 and stage 7 meetings (technical/security, procurement/legal) of an enterprise seller Then their kits include the enterprise pack (F-S6-05)"
    it(`${stage} kit of an enterprise seller includes the pack: security and procurement objections, stakeholder map`, async () => {
      db = await openMemoryDb();
      const { kit, ctx } = await kitFor(db, stage, { seller: "enterprise" });
      expect(await isEnterpriseSeller(db, ctx.ws)).toBe(true);
      expect(kit.enterprisePack).toBeTruthy();
      expect(kit.enterprisePack!.sections.map((s: { key: string }) => s.key)).toEqual(expect.arrayContaining([...PACK_SECTIONS]));
      expectFilledOrNoHistory(kit.enterprisePack!.sections);
    });
  }

  // @spec: prompts/BP-27-kit-pipeline-extras.md "an enterprise pack with no history yet"
  it("an enterprise pack with no history yet says so in every pack section, and the kit still opens", async () => {
    db = await openMemoryDb();
    const { kit } = await kitFor(db, "procurement_legal", { seller: "enterprise", empty: [...PACK_SECTIONS] });
    expect(kit.enterprisePack).toBeTruthy();
    for (const s of kit.enterprisePack!.sections) {
      expect(s.items).toEqual([]);
      expect(s.emptyText).toBe(NO_HISTORY);
    }
  });

  // @spec: docs/design/PERSONAS.md "| E | Enterprise / regulated seller | selling to banks | Long cycles, many stakeholders, security reviews, slip alarms |"
  it("a regulated seller counts as an enterprise seller and gets the pack", async () => {
    db = await openMemoryDb();
    const { kit, ctx } = await kitFor(db, "technical_security", { seller: "regulated" });
    expect(await isEnterpriseSeller(db, ctx.ws)).toBe(true);
    expect(kit.enterprisePack).toBeTruthy();
  });

  // @spec: prompts/BP-27-kit-pipeline-extras.md "included in the technical/security (3) and procurement/legal (7) kits, for enterprise sellers only."
  it("a seller to startups and SMBs gets no pack in the stage 3 or stage 7 kit", async () => {
    db = await openMemoryDb();
    const { kit, ctx } = await kitFor(db, "technical_security", { seller: "smb" });
    expect(await isEnterpriseSeller(db, ctx.ws)).toBe(false);
    expect(kit.enterprisePack ?? null).toBeNull();
  });
});
