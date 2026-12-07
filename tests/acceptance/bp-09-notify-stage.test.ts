// BP-09 acceptance: notifications (D116 as amended by D118, D410), the stage-switch "Keep or
// redraft for {stage}?" question (D104, AGENTS §6), and the mutation scope for the approval core
// (D410). Email-to-self can only ever reach the signed-in founder (BR-6).
import { describe, expect, it, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { openMemoryDb, type Db } from "../support/db";
import { ROOT, fixture } from "../support/helpers";
import { T0, scriptedAgents, writerOutput, reviewerVerdict } from "../support/drafting";
import { approverCtx, seedSequence, FOUNDER_EMAIL, count } from "../support/approval";
import { approveSequence } from "@/lib/approval/approve";
import { storedSequenceHash } from "@/lib/approval/hash";
import { listNotifications, markNotificationRead } from "@/lib/notify/outbox";
import { sendEmailToSelf } from "@/lib/notify/email-self";
import { askKeepOrRedraft, answerKeepOrRedraft } from "@/lib/approval/stage-switch";
import { expireQuestions } from "@/lib/jobs/questions";
import { scanSelfEmailRoutes } from "../../tooling/checks/self-email-route.mjs";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

function fakeGmail() {
  const sent: Array<{ to: string; raw: string }> = [];
  return {
    sent,
    async send(msg: { to: string; raw: string }) {
      sent.push(msg);
      return { ok: true as const, data: { id: `g-${sent.length}` } };
    },
  };
}

describe("notifications (D116, D410)", () => {
  // @spec: prompts/BP-09-owner-approval.md "Given an approval Then one in-app notification is created"
  it("an approval creates one in-app notification with no message body in it; it can be marked read", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    expect((await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 })).ok).toBe(true);
    const rows = await db.query<{ type: string; channel: string; payload: Record<string, unknown>; read_at: string | null }>(
      "select type, channel, payload, read_at from notifications_outbox",
    );
    const inApp = rows.rows.filter((r) => r.channel === "in_app");
    expect(inApp).toHaveLength(1);
    expect(inApp[0].type).toMatch(/approv/);
    const body = (await db.query<{ body: string }>("select body from message_bodies limit 1")).rows[0].body;
    expect(JSON.stringify(inApp[0].payload)).not.toContain(body.slice(0, 40));
    const list = await listNotifications(db, s.ws);
    expect(list.unread).toBe(1);
    expect((await markNotificationRead(db, approverCtx(s.ws), { id: list.items[0].id })).ok).toBe(true);
    expect((await listNotifications(db, s.ws)).unread).toBe(0);
  });

  // @spec: prompts/BP-09-owner-approval.md "Given an email-to-self notification whose recipient is not the signed-in founder, or is any address in `people` Then the sender refuses"
  it("email-to-self refuses any address but the signed-in founder's, and any address in people", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    const id = (await listNotifications(db, s.ws)).items[0].id;
    const prospect = (await db.query<{ email: string }>("select email from people where id = $1", [s.personId])).rows[0].email;
    const gmail = fakeGmail();
    const other = await sendEmailToSelf(db, { ws: s.ws, notificationId: id, to: "someone@else.example.com", signedInEmail: FOUNDER_EMAIL, gmail, nowMs: T0 });
    expect(other).toMatchObject({ ok: false, code: "not_founder" });
    const toProspect = await sendEmailToSelf(db, { ws: s.ws, notificationId: id, to: prospect, signedInEmail: prospect, gmail, nowMs: T0 });
    expect(toProspect).toMatchObject({ ok: false, code: "recipient_in_people" });
    const noSession = await sendEmailToSelf(db, { ws: s.ws, notificationId: id, to: FOUNDER_EMAIL, signedInEmail: null, gmail, nowMs: T0 });
    expect(noSession.ok).toBe(false);
    expect(gmail.sent).toEqual([]);
    const ok = await sendEmailToSelf(db, { ws: s.ws, notificationId: id, to: FOUNDER_EMAIL.toUpperCase(), signedInEmail: FOUNDER_EMAIL, gmail, nowMs: T0 });
    expect(ok.ok).toBe(true);
    expect(gmail.sent.map((m) => m.to.toLowerCase())).toEqual([FOUNDER_EMAIL]);
    expect(await count(db, "select * from notifications_outbox where channel = 'email_self' and sent_at is not null")).toBe(1);
    expect(await count(db, "select * from sends")).toBe(0);
  });

  // @spec: prompts/BP-09-owner-approval.md "the sender refuses and the lint fails on any other route (D116, BR-6)"
  it("the route lint fails on a planted second route to email-to-self and passes on src/", () => {
    expect(scanSelfEmailRoutes({ root: ROOT, paths: [fixture("self-email-other-route.ts")] }).ok).toBe(false);
    expect(scanSelfEmailRoutes({ root: ROOT }).ok).toBe(true);
  });
});

describe("stage switch: Keep or redraft (D104, AGENTS §6)", () => {
  // @spec: prompts/BP-09-owner-approval.md "Given a stage switch with 3 active approved accounts Then each gets one \"Keep or redraft for {stage}?\" question and their approved text keeps going unchanged (D104)."
  it("3 approved accounts get one question each, idempotently; approved text and hashes do not change", async () => {
    db = await openMemoryDb();
    const seqs = [];
    for (let i = 0; i < 3; i++) {
      const s = await seedSequence(db, { domain: `stage${i}.example.com` });
      await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
      seqs.push({ ...s, hash: await storedSequenceHash(db, s.sequenceId) });
    }
    const ws = seqs[0].ws;
    await askKeepOrRedraft(db, { ws, stage: "series_a_plus", nowMs: T0 });
    await askKeepOrRedraft(db, { ws, stage: "series_a_plus", nowMs: T0 });
    const qs = await db.query<{ question: string; safe_default: string; options: Array<{ id: string }> }>("select question, safe_default, options from agent_questions where status = 'open'");
    expect(qs.rows).toHaveLength(3);
    for (const q of qs.rows) {
      expect(q.question).toMatch(/^Keep or redraft for Series A\+\?/);
      expect(q.safe_default).toBe("keep");
      expect(q.options.map((o) => o.id).sort()).toEqual(["keep", "redraft"]);
    }
    for (const s of seqs) expect(await storedSequenceHash(db, s.sequenceId)).toBe(s.hash);
    expect(await count(db, "select * from approvals where undone_at is null")).toBe(3);
  });

  // @spec: prompts/BP-09-owner-approval.md "| STAGE.keep_redraft | \"Keep\" / \"Redraft for {stage}\" agent question | Owner | Stage switched, active account | Answers | Question closes | Keep: nothing changes; Redraft: new draft needing approval for unsent steps | Expired: keep (approved text continues) |"
  it("Keep changes nothing; Redraft makes a new draft that needs approval; expiry keeps", async () => {
    db = await openMemoryDb();
    const made = [];
    for (let i = 0; i < 3; i++) {
      const s = await seedSequence(db, { domain: `kr${i}.example.com` });
      await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
      made.push(s);
    }
    const ws = made[0].ws;
    await askKeepOrRedraft(db, { ws, stage: "series_a_plus", nowMs: T0 });
    const q = async (accountId: string) =>
      (await db!.query<{ id: string }>("select id from agent_questions where status = 'open' and unlocks = $1", [accountId])).rows[0].id;
    const keepQ = await q(made[0].accountId);
    const redraftQ = await q(made[1].accountId);
    expect((await answerKeepOrRedraft(db, approverCtx(ws), { questionId: keepQ, choice: "keep", nowMs: T0 })).ok).toBe(true);
    expect(await count(db, "select * from approvals where subject_id = $1 and undone_at is null", [made[0].sequenceId])).toBe(1);
    const call = scriptedAgents({ writer: [writerOutput({ stage: "series_a_plus" })], reviewer: [reviewerVerdict()] }).call;
    expect((await answerKeepOrRedraft(db, approverCtx(ws), { questionId: redraftQ, choice: "redraft", call, nowMs: T0 })).ok).toBe(true);
    expect(await count(db, "select * from approvals where subject_id = $1 and undone_at is null", [made[1].sequenceId])).toBe(0);
    expect((await db.query<{ status: string }>("select status from accounts where id = $1", [made[1].accountId])).rows[0].status).toBe("awaiting_owner");
    await expireQuestions(db, T0 + 30 * 86_400_000);
    expect(await count(db, "select * from approvals where subject_id = $1 and undone_at is null", [made[2].sequenceId])).toBe(1);
    const third = await db.query<{ answer: string }>("select answer from agent_questions where unlocks = $1", [made[2].accountId]);
    expect(third.rows[0].answer).toBe("keep");
  });
});

describe("mutation scope for the approval core (D410)", () => {
  // @spec: prompts/BP-09-owner-approval.md "put them in `src/lib/approval/` and add `src/lib/approval/**` to `tooling/mutation-scope.json` (activatedBy BP-09) and the `stryker.conf.json` mutate list"
  it("src/lib/approval/** is in the mutation scope (activatedBy BP-09) and in Stryker's mutate list", () => {
    const scope = JSON.parse(readFileSync(path.join(ROOT, "tooling", "mutation-scope.json"), "utf8")) as { modules: Array<{ glob: string; activatedBy: string }> };
    expect(scope.modules).toContainEqual({ glob: "src/lib/approval/**", activatedBy: "BP-09" });
    const stryker = JSON.parse(readFileSync(path.join(ROOT, "stryker.conf.json"), "utf8")) as { mutate: string[] };
    expect(stryker.mutate).toContain("src/lib/approval/**/*.ts");
  });
});
