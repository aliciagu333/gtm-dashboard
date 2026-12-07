// BP-27 acceptance (tests-first, tests-ahead draft): stage artifacts (F-S6-11): mutual action plan,
// "what an AI will tell them about us" with rebuttals, consent script, lookalike accounts fed back
// to prospecting; each linked from its stage kit; drafts for the founder, never sent (D604).
//
// Module API these tests fix:
//   @/lib/kits/artifacts   ARTIFACT_KINDS = mutual_action_plan / ai_perception / consent_script / lookalikes
//                          artifactLinks(db, ws, kitId) -> { kind, href }[]
//                          openArtifact(db, ws, { kitId, kind }) -> { id, kind, draft: true, editable: true, body,
//                                                                     source?: { name, url, asOf } }
//                          saveArtifact(db, ctx, { artifactId, body, idempotencyId }) -> ActionResult
//   @/lib/kits/consent     CONSENT_REFERENCE = { source: { name, url }, asOf: "YYYY-MM-DD", allParty: string[],
//                          mixed: string[], caveats: string[], eu: string, note } — a dated reference file
//   @/lib/kits/lookalikes  estimateLookalikes(db, ctx, { kitId, candidates: { domain, name }[], nowMs })
//                            -> ActionResult<{ estimateId, accounts, usd, skipped: { domain, reason }[] }> (writes no account)
//                          confirmLookalikes(db, ctx, { estimateId, idempotencyId, nowMs }) -> ActionResult
//                            (BP-25's universe insert path: dedupe by domain, is_suppressed() first; research
//                            runs queued with the estimate; over the cost cap: refused with the reason)
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import {
  T0, DAY, LATER_KITS, idem, setUpWorkspace, seedAccount, seedMeeting, seedKitRow, seedDeal, count,
  suppressDomain, spendWholeCap, tableDump, type KitKey,
} from "../support/kit-extras";
import { ARTIFACT_KINDS, artifactLinks, openArtifact, saveArtifact } from "@/lib/kits/artifacts";
import { CONSENT_REFERENCE } from "@/lib/kits/consent";
import { estimateLookalikes, confirmLookalikes } from "@/lib/kits/lookalikes";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

async function kitAt(d: Db, stage: KitKey, domain = `${stage.replace("_", "")}.example.com`) {
  const ctx = await setUpWorkspace(d, { stage: "seed" });
  const accountId = await seedAccount(d, ctx.ws, domain, stage === "handoff" ? "won" : "opportunity");
  await seedDeal(d, ctx.ws, accountId, { stage: stage === "handoff" ? "won" : "evaluation", closedAtMs: stage === "handoff" ? T0 - DAY : null });
  const meetingId = await seedMeeting(d, ctx.ws, accountId);
  const kitId = await seedKitRow(d, ctx.ws, meetingId, stage);
  return { ctx, accountId, meetingId, kitId };
}

const kindsOf = async (d: Db, ws: string, kitId: string) => (await artifactLinks(d, ws, kitId)).map((l: { kind: string }) => l.kind);

describe("each artifact is linked from its stage kit (F-S6-11)", () => {
  // @spec: research/AG-11-pipeline-closing/MEETING_KIT_SPEC.md "\"what an AI will tell them about us\" + rebuttals (C22, C23, L); consent script flagging all-party states"
  it("every later-stage kit links the AI-perception artifact and the consent script", async () => {
    expect([...ARTIFACT_KINDS].sort()).toEqual(["ai_perception", "consent_script", "lookalikes", "mutual_action_plan"]);
    for (const stage of LATER_KITS) {
      db = await openMemoryDb();
      const k = await kitAt(db, stage);
      expect(await kindsOf(db, k.ctx.ws, k.kitId), stage).toEqual(expect.arrayContaining(["ai_perception", "consent_script"]));
      await db.close();
      db = null;
    }
  });

  // @spec: research/AG-11-pipeline-closing/MEETING_KIT_SPEC.md "Prepares: success-criteria template, mutual plan, KPI tracker, slip flags (C8)."
  it("the pilot kit links the mutual action plan; the handoff kit links the lookalike accounts", async () => {
    db = await openMemoryDb();
    const pilot = await kitAt(db, "pilot");
    expect(await kindsOf(db, pilot.ctx.ws, pilot.kitId)).toContain("mutual_action_plan");
    const handoff = await kitAt(db, "handoff", "handoff.example.com");
    expect(await kindsOf(db, handoff.ctx.ws, handoff.kitId)).toContain("lookalikes");
    for (const l of await artifactLinks(db, pilot.ctx.ws, pilot.kitId)) expect(l.href).toBeTruthy();
  });

  // @spec: prompts/BP-27-kit-pipeline-extras.md "| ART.open | Artifact links (MAP, AI-perception, consent script, lookalikes) | Same | Stage kit | Opens one | Artifact view; drafts are editable | Edits saved | – |"
  it("an artifact opens as an editable draft; an edit is saved with an audit row and nothing is sent", async () => {
    db = await openMemoryDb();
    const k = await kitAt(db, "pilot");
    const map = await openArtifact(db, k.ctx.ws, { kitId: k.kitId, kind: "mutual_action_plan" });
    expect(map).toMatchObject({ kind: "mutual_action_plan", draft: true, editable: true });
    const audit0 = await count(db, "select 1 from audit_log");
    const r = await saveArtifact(db, k.ctx, { artifactId: map.id, body: "Week 1: kickoff with the support lead.", idempotencyId: idem("art") });
    expect(r.ok).toBe(true);
    expect((await openArtifact(db, k.ctx.ws, { kitId: k.kitId, kind: "mutual_action_plan" })).body).toContain("Week 1: kickoff with the support lead.");
    expect(await count(db, "select 1 from audit_log")).toBeGreaterThan(audit0);
    expect(await count(db, "select 1 from sends")).toBe(0);
  });
});

describe("consent script (F-S6-11, D604)", () => {
  // @spec: prompts/BP-27-kit-pipeline-extras.md "The consent script's state list is a dated reference file with its source and \"check current law\", never legal advice"
  it("shows its source and date and says check current law; it is a draft, never sent", async () => {
    expect(CONSENT_REFERENCE.source.name).toBeTruthy();
    expect(CONSENT_REFERENCE.source.url).toMatch(/^https:\/\//);
    expect(CONSENT_REFERENCE.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    db = await openMemoryDb();
    const k = await kitAt(db, "technical_security");
    const a = await openArtifact(db, k.ctx.ws, { kitId: k.kitId, kind: "consent_script" });
    expect(a.draft).toBe(true);
    expect(a.source).toMatchObject({ name: CONSENT_REFERENCE.source.name, asOf: CONSENT_REFERENCE.asOf });
    expect(a.body).toMatch(/check current law/i);
    expect(a.body).not.toMatch(/this is legal advice/i);
    expect(await count(db, "select 1 from sends")).toBe(0);
  });

  // @spec: research/AG-11-pipeline-closing/MEETING_KIT_SPEC.md "consent script flagging all-party states (11 primary + CT, NV, OR, MO mixed; HI/ME caveats) + EU attendees (C17–C20)."
  it("the dated state list: 11 all-party states, CT/NV/OR/MO mixed, HI/ME caveats, EU attendees", () => {
    expect(CONSENT_REFERENCE.allParty).toHaveLength(11);
    expect([...CONSENT_REFERENCE.mixed].sort()).toEqual(["CT", "MO", "NV", "OR"]);
    expect(CONSENT_REFERENCE.caveats).toEqual(expect.arrayContaining(["HI", "ME"]));
    expect(CONSENT_REFERENCE.eu).toBeTruthy();
    expect(CONSENT_REFERENCE.note).toMatch(/check current law/i);
  });
});

describe("lookalikes fed back to prospecting (F-S6-11, D604)", () => {
  const candidates = [
    { domain: "northwind.example.com", name: "Northwind" },
    { domain: "Northwind.example.com", name: "Northwind again" },
    { domain: "existing.example.com", name: "Existing" },
    { domain: "blocked.example.com", name: "Blocked" },
    { domain: "fabrikam.example.com", name: "Fabrikam" },
  ];

  // @spec: prompts/BP-27-kit-pipeline-extras.md "Given each artifact Then it is linked from its stage kit, the consent script shows its source and date, and lookalikes enter as universe accounts only after the estimate is confirmed (F-S6-11)."
  it("the estimate writes no account; confirming adds universe accounts (deduped, suppressed skipped) and queues research", async () => {
    db = await openMemoryDb();
    const k = await kitAt(db, "handoff");
    await seedAccount(db, k.ctx.ws, "existing.example.com", "watch");
    await suppressDomain(db, k.ctx.ws, "blocked.example.com");
    const before = await tableDump(db, "accounts");
    const est = await estimateLookalikes(db, k.ctx, { kitId: k.kitId, candidates, nowMs: T0 });
    expect(est.ok).toBe(true);
    if (!est.ok) return;
    const e = est.data!;
    expect(e.accounts).toBe(2);
    expect(e.usd).toBeGreaterThan(0);
    expect(e.skipped).toEqual(expect.arrayContaining([
      expect.objectContaining({ domain: "existing.example.com" }),
      expect.objectContaining({ domain: "blocked.example.com", reason: "suppressed" }),
    ]));
    expect(await tableDump(db, "accounts")).toBe(before);

    const c = await confirmLookalikes(db, k.ctx, { estimateId: e.estimateId, idempotencyId: idem("look"), nowMs: T0 });
    expect(c.ok).toBe(true);
    const added = (await db.query<{ domain_norm: string; status: string }>(
      "select domain_norm, status from accounts where domain_norm in ('northwind.example.com', 'fabrikam.example.com') order by domain_norm",
    )).rows;
    expect(added).toEqual([{ domain_norm: "fabrikam.example.com", status: "universe" }, { domain_norm: "northwind.example.com", status: "universe" }]);
    expect(await count(db, "select 1 from accounts where domain_norm = 'blocked.example.com'")).toBe(0);
    expect(await count(db, "select 1 from accounts where domain_norm = 'existing.example.com'")).toBe(1);
    expect(await count(db, "select 1 from jobs where kind like 'research%'")).toBeGreaterThanOrEqual(1);
    // Confirming the same estimate again adds nothing (dedupe by domain; UI-91).
    await confirmLookalikes(db, k.ctx, { estimateId: e.estimateId, idempotencyId: idem("look"), nowMs: T0 });
    expect(await count(db, "select 1 from accounts where status = 'universe'")).toBe(2);
  });

  // @spec: prompts/BP-27-kit-pipeline-extras.md "| LOOKALIKE.send | \"Add lookalikes to research\" | Owner | Lookalike artifact | Confirms | Accounts queued for research | Research run with estimate | Cost cap: refused with reason |"
  it("over the cost cap the confirm is refused with the reason and nothing is added or queued", async () => {
    db = await openMemoryDb();
    const k = await kitAt(db, "handoff");
    const est = await estimateLookalikes(db, k.ctx, { kitId: k.kitId, candidates: candidates.slice(0, 1), nowMs: T0 });
    expect(est.ok).toBe(true);
    await spendWholeCap(db, k.ctx.ws, T0);
    const accounts0 = await tableDump(db, "accounts");
    const jobs0 = await count(db, "select 1 from jobs");
    const r = await confirmLookalikes(db, k.ctx, { estimateId: est.ok ? est.data!.estimateId : "", idempotencyId: idem("look"), nowMs: T0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/cost cap|daily (spending )?(cap|limit)/i);
    expect(await tableDump(db, "accounts")).toBe(accounts0);
    expect(await count(db, "select 1 from jobs")).toBe(jobs0);
  });
});
