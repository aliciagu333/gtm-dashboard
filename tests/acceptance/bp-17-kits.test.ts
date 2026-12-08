// BP-17 acceptance (Tier 2, written with the code): meeting kits (agent 11), the pre-seed interview
// guide and commitment rate, and prep timing through the founder notifier.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, approverCtx, seedMeeting, scriptedModel, kitAnswer, HOUR, DAY } from "../support/meetings";
import { count } from "../support/booking-seed";
import { buildKit, getKit, NO_HISTORY, PARTIAL_LABEL, trimSayThis } from "@/lib/meetings/kit";
import { commitmentRate, LADDER_RUNGS } from "@/lib/meetings/ladder";
import { runPrepNotifications, dueAlerts } from "@/lib/meetings/prep";
import { setProviderForTest } from "@/lib/contracts/providers";
import type { FounderNotification } from "@/lib/contracts/notify";
import type { SearchResult } from "@/lib/contracts/research";

let db: Db | null = null;
afterEach(async () => {
  setProviderForTest("notify-founder", undefined);
  await db?.close();
  db = null;
});

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const searchOk = async (): Promise<SearchResult> => ({ status: "ok", results: [{ url: "https://news.example.com/a", title: "Brightwell raises a seed round", pageAge: null }], dropped: 0 });
const searchDown = async (): Promise<SearchResult> => ({ status: "error", errorCode: "network" });

describe("kits by stage (F-S6-01)", () => {
  for (const stage of ["pre_seed", "seed", "series_a_plus"] as const) {
    for (const kind of ["discovery", "demo"] as const) {
      // @spec: prompts/BP-17-meeting-kits.md "Discovery and demo kits at each stage: every section filled or \"No history yet\", every fact cited, \"Say this\" ≤120 words"
      it(`${stage} ${kind}: sections filled or "No history yet", every fact cited, Say this first and ≤120 words`, async () => {
        db = await openMemoryDb();
        const m = await seedMeeting(db, { stage });
        const { model } = scriptedModel({ meeting_kit: [kitAnswer({ ref: m.claimId, uncited: "They are about to churn from their vendor", emptySections: ["objections"] })] });
        const r = await buildKit(db, approverCtx(m.ws), { meetingId: m.meetingId, kind, model, search: searchOk, nowMs: T0 });
        expect(r.ok).toBe(true);
        const kit = (await getKit(db, m.ws, m.meetingId))!;
        expect(kit.companyStage).toBe(stage);
        expect(kit.kind).toBe(kind);
        expect(kit.order[0]).toBe("say_this");
        expect(words(kit.sayThis)).toBeLessThanOrEqual(120);
        const known = new Set(kit.sources.map((s) => s.ref));
        for (const sec of kit.sections) {
          if (sec.items.length === 0) expect(sec.emptyText).toBe(NO_HISTORY);
          for (const item of sec.items) expect(item.refs.every((r) => known.has(r)) && item.refs.length > 0).toBe(true);
        }
        expect(kit.sections.find((s) => s.key === "objections")!.emptyText).toBe(NO_HISTORY);
        expect(JSON.stringify(kit.sections)).not.toContain("about to churn");
        expect(kit.version).toBe(1);
        expect(kit.partial).toBe(false);
      });
    }
  }

  // @spec: prompts/BP-17-meeting-kits.md "\"Say this\" ≤120 words"
  it("a 150-word Say this is retried once, then never shown over 120 words", async () => {
    db = await openMemoryDb();
    const m = await seedMeeting(db);
    const { model, calls } = scriptedModel({ meeting_kit: [kitAnswer({ ref: m.claimId, sayThisWords: 150 }), kitAnswer({ ref: m.claimId, sayThisWords: 150 })] });
    await buildKit(db, approverCtx(m.ws), { meetingId: m.meetingId, kind: "discovery", model, search: searchOk, nowMs: T0 });
    expect(calls).toHaveLength(2);
    expect(words((await getKit(db, m.ws, m.meetingId))!.sayThis)).toBeLessThanOrEqual(120);
    expect(words(trimSayThis("One. ".repeat(200)))).toBeLessThanOrEqual(120);
  });

  // @spec: prompts/BP-17-meeting-kits.md "qualification fields show known/unknown, never a number (F-S6-01)"
  it("qualification is known/unknown only; a numeric state becomes unknown", async () => {
    db = await openMemoryDb();
    const m = await seedMeeting(db);
    const { model } = scriptedModel({ meeting_kit: [kitAnswer({ ref: m.claimId, qualificationState: "80%" })] });
    await buildKit(db, approverCtx(m.ws), { meetingId: m.meetingId, kind: "discovery", model, search: searchOk, nowMs: T0 });
    const kit = (await getKit(db, m.ws, m.meetingId))!;
    expect(kit.qualification).toHaveLength(5);
    for (const q of kit.qualification) expect(["known", "unknown"]).toContain(q.state);
    expect(kit.qualification[0].state).toBe("unknown");
    expect(JSON.stringify(kit.qualification)).not.toMatch(/\d/);
  });

  // @spec: prompts/BP-17-meeting-kits.md "Research call fails → the kit is marked \"partial — missing fresh news\" and still opens."
  it("research call down: the kit opens, labelled partial", async () => {
    db = await openMemoryDb();
    const m = await seedMeeting(db);
    const { model } = scriptedModel({ meeting_kit: [kitAnswer({ ref: m.claimId })] });
    expect((await buildKit(db, approverCtx(m.ws), { meetingId: m.meetingId, kind: "demo", model, search: searchDown, nowMs: T0 })).ok).toBe(true);
    const kit = (await getKit(db, m.ws, m.meetingId))!;
    expect(kit.partial).toBe(true);
    expect(kit.label).toBe(PARTIAL_LABEL);
    expect(PARTIAL_LABEL).toBe("partial — missing fresh news");
  });

  // @spec: prompts/BP-17-meeting-kits.md "kit version logged"
  it("a rebuild is a new kit version and writes one audit row each", async () => {
    db = await openMemoryDb();
    const m = await seedMeeting(db);
    const { model } = scriptedModel({ meeting_kit: [kitAnswer({ ref: m.claimId })] });
    await buildKit(db, approverCtx(m.ws), { meetingId: m.meetingId, kind: "discovery", model, search: searchOk, nowMs: T0 });
    await buildKit(db, approverCtx(m.ws), { meetingId: m.meetingId, kind: "discovery", model, search: searchOk, nowMs: T0 + 1 });
    expect((await getKit(db, m.ws, m.meetingId))!.version).toBe(2);
    expect(await count(db, "select * from audit_log where action = 'meeting.kit.build'")).toBe(2);
  });
});

describe("pre-seed (F-S6-04, F-S6-14)", () => {
  // @spec: prompts/BP-17-meeting-kits.md "A pre-seed meeting uses the interview guide and shows the commitment rate with its denominator (F-S6-04)"
  it("the pre-seed kit carries the interview guide and the commitment rate with its denominator", async () => {
    db = await openMemoryDb();
    const m = await seedMeeting(db, { stage: "pre_seed" });
    const { model } = scriptedModel({ meeting_kit: [kitAnswer({ ref: m.claimId })] });
    await buildKit(db, approverCtx(m.ws), { meetingId: m.meetingId, kind: "discovery", model, search: searchOk, nowMs: T0 });
    const kit = (await getKit(db, m.ws, m.meetingId))!;
    expect(kit.interviewGuide!.map((g) => g.title)).toEqual(expect.arrayContaining(["Last time it happened", "Workarounds and spend", "Close: ask for a commitment"]));
    expect(kit.commitmentRate).toEqual({ committed: 0, asked: 0, text: "No commitments asked yet" });
    expect(await commitmentRate(db, m.ws)).toEqual({ committed: 0, asked: 0, text: "No commitments asked yet" });
    expect(LADDER_RUNGS).toEqual(["user_call", "intro", "artifact", "design_partner", "paid_pilot"]);
  });

  // @spec: prompts/BP-17-meeting-kits.md "Pre-seed kit from research/AG-1-founder-market/INTERVIEW_GUIDE.md"
  it("a seed kit has neither", async () => {
    db = await openMemoryDb();
    const m = await seedMeeting(db, { stage: "seed" });
    const { model } = scriptedModel({ meeting_kit: [kitAnswer({ ref: m.claimId })] });
    await buildKit(db, approverCtx(m.ws), { meetingId: m.meetingId, kind: "discovery", model, search: searchOk, nowMs: T0 });
    const kit = (await getKit(db, m.ws, m.meetingId))!;
    expect(kit.interviewGuide).toBeNull();
    expect(kit.commitmentRate).toBeNull();
  });
});

describe("prep timing (F-S6-03)", () => {
  const capture = () => {
    const sent: FounderNotification[] = [];
    setProviderForTest("notify-founder", {
      notify: async (_ws, n) => {
        sent.push(n);
        return { id: String(sent.length) };
      },
      unread: async () => [],
      markRead: async () => undefined,
    });
    return sent;
  };

  // @spec: prompts/BP-17-meeting-kits.md "Meeting tomorrow, app open → the digest includes it the day before and an alert shows 2 hours before"
  it("the day before goes to the digest; 2 hours before, one alert; each once", async () => {
    db = await openMemoryDb();
    const sent = capture();
    const start = T0 + DAY + 3 * HOUR;
    const m = await seedMeeting(db, { startsAtMs: start });
    await runPrepNotifications(db, { ws: m.ws, nowMs: T0, zone: "UTC" });
    await runPrepNotifications(db, { ws: m.ws, nowMs: T0 + HOUR, zone: "UTC" });
    expect(sent.filter((n) => n.kind === "digest")).toHaveLength(1);
    await runPrepNotifications(db, { ws: m.ws, nowMs: start - 2 * HOUR, zone: "UTC" });
    await runPrepNotifications(db, { ws: m.ws, nowMs: start - 2 * HOUR + 60_000, zone: "UTC" });
    const alerts = sent.filter((n) => n.kind === "meeting_prep");
    expect(alerts).toHaveLength(1);
    expect(alerts[0].link).toBe(`/meetings?id=${m.meetingId}`);
    for (const n of sent) expect(n).not.toHaveProperty("recipient");
  });

  // @spec: prompts/BP-17-meeting-kits.md "app closed at alert time → shown at next open if the meeting has not started; never emailed to anyone but the founder (F-S6-03)"
  it("closed at alert time: shown at the next open before the start, not after", async () => {
    db = await openMemoryDb();
    const sent = capture();
    const m = await seedMeeting(db, { startsAtMs: T0 + DAY });
    await runPrepNotifications(db, { ws: m.ws, nowMs: T0 + DAY - 30 * 60_000, zone: "UTC" });
    expect(sent.filter((n) => n.kind === "meeting_prep")).toHaveLength(1);
    const late = await seedMeeting(db, { startsAtMs: T0 + DAY + HOUR, domain: "late.example.com" });
    await runPrepNotifications(db, { ws: late.ws, nowMs: T0 + DAY + 2 * HOUR, zone: "UTC" });
    expect(sent.filter((n) => n.link === `/meetings?id=${late.meetingId}`)).toEqual([]);
  });

  // @spec: prompts/BP-17-meeting-kits.md "when the app is closed the booking tool's reminders cover it and the Meetings page says so"
  it("notifier not built yet: nothing is marked sent, and the Meetings page still lists the alert", async () => {
    db = await openMemoryDb();
    const m = await seedMeeting(db, { startsAtMs: T0 + DAY });
    const r = await runPrepNotifications(db, { ws: m.ws, nowMs: T0 + DAY - HOUR, zone: "UTC" });
    expect(r.alerts).toEqual([]);
    expect(await count(db, "select * from meetings where prep_alert_at is not null")).toBe(0);
    expect((await dueAlerts(db, m.ws, T0 + DAY - HOUR, "UTC")).map((a) => a.meetingId)).toEqual([m.meetingId]);
  });
});

describe("automatic prep builds each kit once (D522)", () => {
  // @spec: prompts/BP-17-meeting-kits.md "Discovery and demo kits at each stage: every section filled or \"No history yet\", every fact cited, \"Say this\" ≤120 words"
  it("two overlapping page loads build one kit and call the model once", async () => {
    db = await openMemoryDb();
    const m = await seedMeeting(db);
    const { model, calls } = scriptedModel({ meeting_kit: [kitAnswer({ ref: m.claimId }), kitAnswer({ ref: m.claimId })] });
    const { ensureKits } = await import("@/lib/app/meetings-view");
    const deps = { model, qx: null, search: searchOk } as unknown as Parameters<typeof ensureKits>[2];
    const [a, b] = await Promise.all([ensureKits(db, approverCtx(m.ws), deps, T0), ensureKits(db, approverCtx(m.ws), deps, T0 + 1)]);
    expect(a + b).toBe(2); // the second caller shares the first run's result
    expect(calls).toHaveLength(1);
    expect(await count(db, "select id from meeting_kits")).toBe(1);
    // A later automatic pass leaves the kit alone.
    expect(await ensureKits(db, approverCtx(m.ws), deps, T0 + HOUR)).toBe(0);
    expect(await count(db, "select id from meeting_kits")).toBe(1);
  });
});
