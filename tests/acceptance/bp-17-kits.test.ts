// BP-17 acceptance: meeting kits by stage (F-S6-01, agent 11), the pre-seed interview guide and
// commitment rate (F-S6-04), the ladder and design-partner terms (F-S6-14), and prep timing
// (F-S6-03) through BP-09's notifications.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, scriptedAgents } from "../support/drafting";
import { approverCtx, FOUNDER_EMAIL, count } from "../support/approval";
import { seedMeeting, kitOutput, HOUR, DAY } from "../support/meetings";
import { buildKit, getKit, NO_HISTORY, PARTIAL_LABEL } from "@/lib/meetings/kit";
import { LADDER_RUNGS, DEFAULT_PARTNER_TERMS, savePartnerTerms, commitmentRate } from "@/lib/meetings/ladder";
import { runPrepNotifications } from "@/lib/meetings/prep";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const research = { ok: async () => ({ ok: true as const, claims: [] }), down: async () => ({ ok: false as const, error: "network" }) };

describe("kits by stage (F-S6-01, agent 11)", () => {
  for (const stage of ["pre_seed", "seed", "series_a_plus"] as const) {
    for (const kind of ["discovery", "demo"] as const) {
      // @spec: prompts/BP-17-meeting-kits.md "Given a discovery or demo meeting at each stage When its kit is built Then every section is filled or says \"No history yet\", every fact is cited, and \"Say this\" is ≤120 words (F-S6-01)."
      it(`${stage} ${kind}: sections filled or 'No history yet', every fact cited, Say this ≤120 words`, async () => {
        db = await openMemoryDb();
        const m = await seedMeeting(db, { stage });
        const { call } = scriptedAgents({ meeting_kit: [kitOutput({ claimId: m.claimId, stage, uncited: "They are about to churn from their vendor", emptySections: ["objections"] })] });
        const r = await buildKit(db, approverCtx(m.ws), { meetingId: m.meetingId, kind, call, research: research.ok, nowMs: T0 });
        expect(r.ok).toBe(true);
        const kit = await getKit(db, m.ws, m.meetingId);
        expect(kit.companyStage).toBe(stage);
        expect(kit.stage).toBe(kind); // meeting_kits.stage is the kit stage (D601, D605, D522)
        expect(kit.kind).toBe(kind);
        expect(words(kit.sayThis)).toBeLessThanOrEqual(120);
        expect(kit.order[0]).toBe("say_this");
        for (const sec of kit.sections) {
          if (sec.items.length === 0) expect(sec.emptyText, sec.key).toBe(NO_HISTORY);
          for (const it of sec.items) expect(it.claimIds.length, `${sec.key}: ${it.text}`).toBeGreaterThan(0);
        }
        expect(NO_HISTORY).toBe("No history yet");
        expect(JSON.stringify(kit.sections)).not.toContain("about to churn");
        expect(kit.version).toBeGreaterThanOrEqual(1);
      });
    }
  }

  // @spec: docs/spec/AGENTS.md "say_this (120 words or fewer)"
  it("a 150-word Say this from the model is never shown as is", async () => {
    db = await openMemoryDb();
    const m = await seedMeeting(db);
    const { call } = scriptedAgents({ meeting_kit: [kitOutput({ claimId: m.claimId, sayThisWords: 150 }), kitOutput({ claimId: m.claimId, sayThisWords: 90 })] });
    await buildKit(db, approverCtx(m.ws), { meetingId: m.meetingId, kind: "discovery", call, research: research.ok, nowMs: T0 });
    expect(words((await getKit(db, m.ws, m.meetingId)).sayThis)).toBeLessThanOrEqual(120);
  });

  // @spec: prompts/BP-17-meeting-kits.md "Given qualification fields Then each shows known or unknown, never a number (F-S6-01)."
  it("qualification is known/unknown only; a numeric state from the model becomes unknown", async () => {
    db = await openMemoryDb();
    const m = await seedMeeting(db);
    const { call } = scriptedAgents({ meeting_kit: [kitOutput({ claimId: m.claimId, qualificationState: "80%" })] });
    await buildKit(db, approverCtx(m.ws), { meetingId: m.meetingId, kind: "discovery", call, research: research.ok, nowMs: T0 });
    const kit = await getKit(db, m.ws, m.meetingId);
    expect(kit.qualification).toHaveLength(5);
    for (const q of kit.qualification) expect(["known", "unknown"]).toContain(q.state);
    expect(kit.qualification[0].state).toBe("unknown");
    expect(JSON.stringify(kit)).not.toMatch(/\d+\s*%|score/i);
  });

  // @spec: prompts/BP-17-meeting-kits.md "Given the research call fails Then the kit is marked \"partial — missing fresh news\" and still opens (agent 11)."
  it("research call down: the kit opens, labelled partial", async () => {
    db = await openMemoryDb();
    const m = await seedMeeting(db);
    const { call } = scriptedAgents({ meeting_kit: [kitOutput({ claimId: m.claimId })] });
    const r = await buildKit(db, approverCtx(m.ws), { meetingId: m.meetingId, kind: "demo", call, research: research.down, nowMs: T0 });
    expect(r.ok).toBe(true);
    const kit = await getKit(db, m.ws, m.meetingId);
    expect(kit.partial).toBe(true);
    expect(PARTIAL_LABEL).toBe("partial — missing fresh news");
    expect(kit.label).toBe(PARTIAL_LABEL);
  });
});

describe("pre-seed: interview guide, commitment rate, ladder (F-S6-04, F-S6-14)", () => {
  // @spec: prompts/BP-17-meeting-kits.md "Given a pre-seed meeting Then the kit uses the interview guide and shows the commitment rate with its denominator (F-S6-04)."
  it("the pre-seed discovery kit carries the interview guide sections and 'N of M' commitment rate", async () => {
    db = await openMemoryDb();
    const m = await seedMeeting(db, { stage: "pre_seed" });
    const { call } = scriptedAgents({ meeting_kit: [kitOutput({ claimId: m.claimId, stage: "pre_seed" })] });
    await buildKit(db, approverCtx(m.ws), { meetingId: m.meetingId, kind: "discovery", call, research: research.ok, nowMs: T0 });
    const kit = await getKit(db, m.ws, m.meetingId);
    const guide = kit.interviewGuide!.map((g) => g.title);
    expect(guide).toEqual(expect.arrayContaining([expect.stringMatching(/Last time it happened/), expect.stringMatching(/Workarounds and spend/), expect.stringMatching(/commitment/i)]));
    expect(kit.commitmentRate).toEqual({ committed: 0, asked: 0, text: "No commitments asked yet" });
    expect(await commitmentRate(db, m.ws)).toEqual({ committed: 0, asked: 0, text: "No commitments asked yet" });
  });

  // @spec: docs/design/FEATURES.md "5 rungs (user call → intro → artifact/data → design-partner agreement → paid pilot), default terms (5–8 teams, ~3 months, biweekly 30 min, pay-or-convert date)"
  it("five rungs in order and the default design-partner terms; editing terms is saved and audited", async () => {
    expect(LADDER_RUNGS).toEqual(["user_call", "intro", "artifact_data", "design_partner_agreement", "paid_pilot"]);
    expect(DEFAULT_PARTNER_TERMS).toMatchObject({ teams: "5–8", length: "about 3 months", cadence: "biweekly, 30 minutes" });
    expect(DEFAULT_PARTNER_TERMS).toHaveProperty("payOrConvertDate");
    db = await openMemoryDb();
    const m = await seedMeeting(db, { stage: "pre_seed" });
    const r = await savePartnerTerms(db, approverCtx(m.ws), { ...DEFAULT_PARTNER_TERMS, teams: "6", payOrConvertDate: "2027-04-01" });
    expect(r.ok).toBe(true);
    expect(await count(db, "select * from audit_log where action like 'partner.terms%'")).toBe(1);
  });
});

describe("prep timing (F-S6-03)", () => {
  // @spec: prompts/BP-17-meeting-kits.md "Given a meeting tomorrow and the app open at those times Then the digest includes it the day before and an alert shows 2 hours before"
  it("the day-before digest includes it; 2 hours before there is an in-app and a browser alert, once", async () => {
    db = await openMemoryDb();
    const start = T0 + DAY + 3 * HOUR;
    const m = await seedMeeting(db, { startsAtMs: start });
    await runPrepNotifications(db, { ws: m.ws, nowMs: T0, founderEmail: FOUNDER_EMAIL, zone: "UTC" });
    const digest = (await db.query<{ type: string; payload: { meetingIds?: string[] } }>("select type, payload from notifications_outbox where type = 'digest'")).rows;
    expect(digest.flatMap((d) => d.payload.meetingIds ?? [])).toContain(m.meetingId);
    await runPrepNotifications(db, { ws: m.ws, nowMs: start - 2 * HOUR, founderEmail: FOUNDER_EMAIL, zone: "UTC" });
    await runPrepNotifications(db, { ws: m.ws, nowMs: start - 2 * HOUR + 60_000, founderEmail: FOUNDER_EMAIL, zone: "UTC" });
    const alerts = (await db.query<{ channel: string }>("select channel from notifications_outbox where type = 'meeting_alert' order by channel")).rows.map((r) => r.channel);
    expect(alerts.filter((c) => c === "in_app")).toHaveLength(1);
    expect(alerts.filter((c) => c === "browser")).toHaveLength(1);
  });

  // @spec: prompts/BP-17-meeting-kits.md "Given the app closed at the alert time Then the alert shows at the next open if the meeting has not started, and is never emailed to anyone but the founder (F-S6-03)."
  it("closed at alert time: shows at the next open before the start, not after; email only to the founder", async () => {
    db = await openMemoryDb();
    const start = T0 + DAY;
    const m = await seedMeeting(db, { startsAtMs: start });
    await runPrepNotifications(db, { ws: m.ws, nowMs: start - 30 * 60_000, founderEmail: FOUNDER_EMAIL, zone: "UTC" });
    expect(await count(db, "select * from notifications_outbox where type = 'meeting_alert' and channel = 'in_app'")).toBe(1);
    const late = await seedMeeting(db, { startsAtMs: T0 + DAY + HOUR, domain: "late.example.com" });
    await runPrepNotifications(db, { ws: late.ws, nowMs: T0 + DAY + 2 * HOUR, founderEmail: FOUNDER_EMAIL, zone: "UTC" });
    const lateAlerts = (await db.query<{ payload: { meetingId?: string } }>("select payload from notifications_outbox where type = 'meeting_alert'")).rows.filter((r) => r.payload.meetingId === late.meetingId);
    expect(lateAlerts).toEqual([]);
    const recips = (await db.query<{ recipient: string | null }>("select recipient from notifications_outbox where channel = 'email_self'")).rows;
    for (const r of recips) expect(r.recipient).toBe(FOUNDER_EMAIL);
  });
});
