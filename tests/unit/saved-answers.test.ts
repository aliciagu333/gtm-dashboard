// D272: what the founder saved is shown again, a changed mind saves every time, and no action can
// quietly reuse a save key (a reused key reports "saved" and writes nothing).
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { count, idem, ownerCtx } from "../support/stage";
import { DAY, T0, approverCtx, seedMeeting } from "../support/meetings";
import { bookingEmail, MIN } from "../support/booking";
import { seedSequence } from "../support/booking-seed";
import { pickSalesCycle, pickTraction, readSetupAnswers, savePace } from "@/lib/stage/actions";
import { saveHypothesis } from "@/lib/research/step0";
import { loadStep0View } from "@/lib/app/step0-view";
import { saveBookingLink } from "@/lib/booking/actions";
import { captureBookingEmails } from "@/lib/booking/capture";
import { chooseApprover, ownerSeat } from "@/lib/shared/setup";
import { recordApproverChoice } from "@/lib/shared/team";
import { markNoShow } from "@/lib/meetings/outcome";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const HYPOTHESIS = { customerType: "Small clinics", problem: "Paper intake forms", evidence: "Job posts ask for data entry", keepKillRule: "Keep it if 2 of 80 agree to a call" };

describe("setup answers come back (D272)", () => {
  it("nothing is filled in before the founder answers", async () => {
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    expect(await readSetupAnswers(db, ctx.ws)).toMatchObject({ traction: null, cycle: null, weeklyGoal: null, bookingUrl: null });
  });

  it("stage, sales cycle, pace, booking link and hypothesis are read back as saved", async () => {
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    await pickTraction(db, ctx, { traction: "no_customers", idempotencyId: idem("s") });
    await pickSalesCycle(db, ctx, { cycle: "3_6m", idempotencyId: idem("c") });
    await savePace(db, ctx, { minutes: 30, weeklyGoal: 7, idempotencyId: idem("p") });
    await saveBookingLink(db, ctx, { url: "https://cal.com/alex/30min", idempotencyId: idem("b") });
    await saveHypothesis(db, ctx, { ...HYPOTHESIS, idempotencyId: idem("h") });
    expect(await readSetupAnswers(db, ctx.ws)).toEqual({ traction: "no_customers", cycle: "3_6m", minutes: 30, weeklyGoal: 7, bookingUrl: "https://cal.com/alex/30min" });
    expect(await loadStep0View(db, ctx.ws)).toMatchObject({ done: true, hypothesis: HYPOTHESIS });
  });

  it("saving the same hypothesis again keeps one segment; a changed one opens a new segment", async () => {
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    await pickTraction(db, ctx, { traction: "no_customers", idempotencyId: idem("s") });
    const first = await saveHypothesis(db, ctx, { ...HYPOTHESIS, idempotencyId: idem("h") });
    const again = await saveHypothesis(db, ctx, { ...HYPOTHESIS, idempotencyId: idem("h") });
    expect(again).toMatchObject({ ok: true, data: first.ok ? first.data : null });
    expect(await count(db, "select * from segments")).toBe(1);
    await saveHypothesis(db, ctx, { ...HYPOTHESIS, problem: "Missed appointments", idempotencyId: idem("h") });
    expect(await count(db, "select * from segments")).toBe(2);
  });
});

describe("changing your mind and back saves every time (D272)", () => {
  it("the approver choice: me, someone else, me", async () => {
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    for (const choice of ["me", "someone_else", "me"] as const) {
      await recordApproverChoice(db, ctx, choice);
      const r = await db.query<{ c: string }>("select approver_choice as c from workspaces where id = $1", [ctx.ws]);
      expect(r.rows[0].c).toBe(choice);
    }
  });

  it("the invited approver's address: A, B, A", async () => {
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    for (const email of ["a@acme.example", "b@acme.example", "a@acme.example"]) {
      expect((await chooseApprover(db, ctx, { choice: "someone_else", email, nowMs: T0 })).ok).toBe(true);
      expect((await ownerSeat(db, ctx.ws)).email).toBe(email);
    }
  });

  it("a meeting that was a no-show, was moved, and is a no-show again", async () => {
    db = await openMemoryDb();
    const m = await seedMeeting(db, { startsAtMs: T0 });
    const status = async () => (await db!.query<{ s: string }>("select status as s from meetings where id = $1", [m.meetingId])).rows[0].s;
    await markNoShow(db, approverCtx(m.ws), { meetingId: m.meetingId, nowMs: T0 + DAY });
    expect(await status()).toBe("no_show");
    await db.query("update meetings set status = 'rescheduled', starts_at = starts_at + interval '2 days' where id = $1", [m.meetingId]);
    await markNoShow(db, approverCtx(m.ws), { meetingId: m.meetingId, nowMs: T0 + 3 * DAY });
    expect(await status()).toBe("no_show");
  });

  it("a meeting that was cancelled, rebooked and cancelled again ends cancelled", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    const send = async (kind: "new" | "rescheduled" | "cancelled", startMs: number, atMs: number) => {
      const messages = [bookingEmail({ tool: "calendly", kind, uid: "one", startMs, invitee: s.email, receivedMs: atMs })];
      await captureBookingEmails(db!, { ws: s.ws, messages, nowMs: atMs });
      await captureBookingEmails(db!, { ws: s.ws, messages: [], nowMs: atMs + 60 * MIN });
      return (await db!.query<{ s: string }>("select status as s from meetings")).rows.map((r) => r.s);
    };
    await send("new", T0 + 3 * DAY, T0);
    expect(await send("cancelled", T0 + 3 * DAY, T0 + 2 * 60 * MIN)).toEqual(["cancelled"]);
    expect(await send("rescheduled", T0 + 5 * DAY, T0 + 4 * 60 * MIN)).toEqual(["rescheduled"]);
    expect(await send("cancelled", T0 + 5 * DAY, T0 + 6 * 60 * MIN)).toEqual(["cancelled"]);
  });
});

/**
 * Save keys built only from ids: a second use reports success and writes nothing. Each entry says
 * why that is right. A new action whose key has nothing new per use fails here: give it a random
 * id, or add it with its reason.
 */
const ONCE_ONLY: Record<string, string> = {
  "agency.client.new:${ctx.ws}": "only runs while the workspace is not agency-managed, and nothing turns that off",
  "reply.alert_seen:${input.alertId}": "an alert is seen once",
  "help.report.save:${report.id}": "a new report has a new id",
  "notification.read:${String(input?.id)}": "a notification is read once",
  "voice.sample_add:${sampleId}": "a new sample has a new id",
  "research-more:${input.idempotencyId}": "the caller's key",
  "${o.idempotencyId}:erase": "the caller's key",
  "rehearsal.turn:${s.id}:${n + 1}": "one save per turn number",
  "rehearsal.finish:${s.id}": "a rehearsal ends once",
  "recording.consent:${a.meetingId}:${a.scriptVersion}": "consent to one script version, never withdrawn here",
  "recording.upload:${fileKey}": "a new file has a new key",
  "meeting.delete:${a.meetingId}": "deleted once",
  "pipeline.close:${input.dealId}": "a closed deal is refused, and nothing reopens one",
  denied: "always refused",
  "${a.runKey}:account:${a.domain}": "one run",
  "${runKey}:run": "one run",
  "deck:${input.itemId}:${input.version}:${input.verdict}": "one verdict per draft version; a repeat says Already reviewed",
  "draft.unverified_ack:${stepId}:${d.version}:${sentence}": "per draft version; an edit makes a new version",
  "draft.${mode}:${runId}": "one agent run",
  "agent.run:${runId}": "one agent run",
  "sequence.save:${runId}": "one agent run",
  'enrich.run:${ctx.ws}:${v.id}:${prepared.map((p) => p.accountId).join(",")}': "accounts already enriched are left out before the vendor is asked",
  "judge-report:${r.judge}:${r.version}:${r.modelId}:${r.promptHash}:${source}": "one report per judge version",
  "proposal.create:${ctx.ws}:${input.bucket}:${input.cycle}": "one suggestion per area per week",
  "redteam-scratch:${ws}": "test-only scratch account",
  "${SETUP_ACTIONS.ack}:${ctx.ws}": "the data notice is acknowledged once",
  "person.erase:${ctx.ws}:${a.personId}": "a person is erased once",
  "signoff.create:${file.id}": "a new file has a new id",
  "lookalike.estimate:${estimate.id}": "a new estimate has a new id",
  "send.session.start:${session.id}": "a new session has a new id",
  "reply.approve:${input.replyId}:${input.contentHash}": "Tier 1: one approval per reply text, so a reply never sends twice",
  "approval.bulk:${input.batchId}:${item.sequenceId}": "Tier 1: a new batch has a new id",
  "approval.bulk.confirm:${input.batchId}": "Tier 1: a new batch has a new id",
  "approval.bulk.cancel:${input.batchId}": "Tier 1: a new batch has a new id",
};

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return sources(p);
    return /\.tsx?$/.test(e.name) && !/e2e/.test(e.name) ? [p] : [];
  });

describe("no action quietly reuses a save key (D272)", () => {
  it("every key without something new per use is on the list with a reason", () => {
    const fixed = new Set<string>();
    for (const file of sources("src")) {
      for (const m of readFileSync(file, "utf8").matchAll(/idempotencyId: *(?:`([^`]*)`|"([^"]*)")/g)) {
        const key = m[1] ?? m[2];
        if (/^e2e[-.]/.test(key) || /randomUUID|newId\(\)|nowMs|starts_ms/.test(key)) continue;
        fixed.add(key);
      }
    }
    expect([...fixed].filter((k) => !(k in ONCE_ONLY))).toEqual([]);
    expect(Object.keys(ONCE_ONLY).filter((k) => !fixed.has(k))).toEqual([]);
  });
});
