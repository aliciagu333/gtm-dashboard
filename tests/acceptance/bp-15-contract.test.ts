// BP-15 interaction-contract rows (BR-2) driven through the one action wrapper and asserted on
// the database: REPLY.approve (single approval, GC-A3), REPLY.edit, REPLY.dont,
// REPLY.intent.change, REPLY.ai.toggle, REPLY.thread, ALERT.open, STRIP.optouts. v1 has one
// founder per workspace (D118): every control is the Owner's; other roles are refused.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import {
  replyWorld,
  insertReply,
  replyDeps,
  happyModel,
  fakeAnthropic,
  triageAnswer,
  drafterAnswer,
  reviewerAnswer,
  replyRow,
  count,
  ownerCtx,
  STEP1_BODY,
  T0,
  MIN,
  ZONE,
  type ReplyWorld,
} from "../support/replies";
import { handleReply } from "@/lib/replies/handle";
import { setAiSorting, editReplyDraft, dontReply, changeIntent } from "@/lib/replies/actions";
import { replyCards, replyThread } from "@/lib/replies/cards";
import { approveReply } from "@/lib/approval/reply";
import { pendingReplyAlerts, markAlertSeen } from "@/lib/replies/alerts";
import { optOutsHandledToday } from "@/lib/replies/strip";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const audits = (d: Db) => count(d, "select count(*)::int as n from audit_log where action like 'reply.%'");

/** A reply card with a draft waiting (AI on, interested). */
async function cardWithDraft(d: Db, w?: ReplyWorld, text = "This is timely, tell me more.") {
  const world = w ?? (await replyWorld(d));
  const on = await setAiSorting(d, ownerCtx(world.ws), { on: true, noticeSeen: true });
  expect(on.ok).toBe(true);
  const id = await insertReply(d, world, { text });
  const r = replyDeps(happyModel("interested"));
  const res = await handleReply(d, id, r.deps);
  expect(res.draftId).not.toBeNull();
  const card = (await replyCards(d)).find((c) => c.replyId === id)!;
  expect(card).toBeDefined();
  return { w: world, id, card, ...r };
}

describe("REPLY.approve: single Owner approval through approve_reply() (GC-A3)", () => {
  // @spec: prompts/BP-15-replies.md "an approved reply goes through `approve_reply()` (single, GC-A3)"
  it("writes one single approval (no batch), marks the draft approved, audits, and names the send time in their time", async () => {
    db = await openMemoryDb();
    const { w, id, card } = await cardWithDraft(db);
    const before = await audits(db);
    const r = await approveReply(db, ownerCtx(w.ws), { replyId: id, contentHash: card.contentHash, nowMs: T0 + MIN });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data?.sendsAtLabel).toMatch(/their time/);
    const a = await db.query<{ method: string; bulk_batch_id: string | null }>("select method, bulk_batch_id from approvals where subject_type = 'reply' and undone_at is null");
    expect(a.rows).toEqual([{ method: "single", bulk_batch_id: null }]);
    expect(await count(db, "select count(*)::int as n from reply_drafts where reply_id = $1 and status = 'approved'", [id])).toBe(1);
    expect(await audits(db)).toBe(before + 1);
  });

  // @spec: prompts/BP-15-replies.md "Changed since shown: \"Review again\""
  it("changed since shown: a stale content hash is refused and writes no approval", async () => {
    db = await openMemoryDb();
    const { w, id } = await cardWithDraft(db);
    const r = await approveReply(db, ownerCtx(w.ws), { replyId: id, contentHash: "sha256:not-what-was-shown", nowMs: T0 + MIN });
    expect(r.ok).toBe(false);
    expect(await count(db, "select count(*)::int as n from approvals where subject_type = 'reply'")).toBe(0);
  });

  // @spec: prompts/BP-15-replies.md "Given 3 suggested replies When bulk approve runs Then replies are excluded; each reply has its own approval (GC-A3, F-S5-13)."
  it("with 3 suggested replies, a bulk approval of replies is refused (function and database); each needs its own", async () => {
    db = await openMemoryDb();
    const cards = [];
    for (const dom of ["brightwell.example.com", "ostara.example.com", "marlow.example.com"]) {
      const w = await replyWorld(db, { domain: dom });
      cards.push(await cardWithDraft(db, w));
    }
    const ws = cards[0].w.ws;
    // approve_reply() takes exactly one reply
    const many = await approveReply(db, ownerCtx(ws), { replyIds: cards.map((c) => c.id), nowMs: T0 } as never);
    expect(many.ok).toBe(false);
    // the database refuses any bulk or batched reply approval
    const draftId = (await db.query<{ id: string }>("select id from reply_drafts limit 1")).rows[0].id;
    await expect(
      db.query("insert into approvals (workspace_id, subject_type, subject_id, subject_version, method, content_hash) values ($1, 'reply', $2, 1, 'bulk', 'h')", [ws, draftId]),
    ).rejects.toThrow();
    expect(await count(db, "select count(*)::int as n from approvals where subject_type = 'reply'")).toBe(0);
    for (const c of cards) expect((await approveReply(db, ownerCtx(ws), { replyId: c.id, contentHash: c.card.contentHash, nowMs: T0 })).ok).toBe(true);
    expect(await count(db, "select count(*)::int as n from approvals where subject_type = 'reply' and method = 'single'")).toBe(3);
  });

  // @spec: prompts/BP-15-replies.md "single approval, Owner only, refuses bulk (D500)"
  it("only the Owner approves: admin, member and viewer are refused", async () => {
    db = await openMemoryDb();
    const { w, id, card } = await cardWithDraft(db);
    for (const role of ["admin", "member", "viewer"] as const) {
      const r = await approveReply(db, { role, ws: w.ws, actorId: null }, { replyId: id, contentHash: card.contentHash, nowMs: T0 });
      expect(r.ok, role).toBe(false);
    }
    expect(await count(db, "select count(*)::int as n from approvals")).toBe(0);
  });
});

describe("REPLY.edit / REPLY.dont", () => {
  // @spec: prompts/BP-15-replies.md "new body version, any approval voided"
  it("an edit saves a new body version and voids an earlier approval", async () => {
    db = await openMemoryDb();
    const { w, id, card } = await cardWithDraft(db);
    expect((await approveReply(db, ownerCtx(w.ws), { replyId: id, contentHash: card.contentHash, nowMs: T0 })).ok).toBe(true);
    const versions = () => count(db!, "select count(*)::int as n from message_bodies mb join reply_drafts rd on rd.id = mb.reply_draft_id where rd.reply_id = $1", [id]);
    const before = await versions();
    const r = await editReplyDraft(db, ownerCtx(w.ws), { replyId: id, body: "Hi Dana, thanks. Thursday at 2 works for me. Avery" });
    expect(r.ok).toBe(true);
    expect(await versions()).toBe(before + 1);
    expect(await count(db, "select count(*)::int as n from approvals where subject_type = 'reply' and undone_at is null")).toBe(0);
    const now = (await replyCards(db)).find((c) => c.replyId === id)!;
    expect(now.draft).toContain("Thursday at 2");
    expect(now.contentHash).not.toBe(card.contentHash);
  });

  // @spec: prompts/BP-15-replies.md "status dont_reply, audit"
  it("Don't reply sets status dont_reply, closes the card and audits", async () => {
    db = await openMemoryDb();
    const { w, id } = await cardWithDraft(db);
    const before = await audits(db);
    expect((await dontReply(db, ownerCtx(w.ws), { replyId: id })).ok).toBe(true);
    expect((await replyRow(db, id)).status).toBe("dont_reply");
    expect((await replyCards(db)).map((c) => c.replyId)).not.toContain(id);
    expect(await audits(db)).toBe(before + 1);
  });
});

describe("REPLY.intent.change", () => {
  // @spec: prompts/BP-15-replies.md "re-label logged, may add a suppression, never remove one"
  it("picking another intent regenerates the draft for it and logs the re-label", async () => {
    db = await openMemoryDb();
    const { w, id, card } = await cardWithDraft(db);
    const model = fakeAnthropic({ mid: () => drafterAnswer({ proposed_action: "answer", decision: "Answer the pricing question", draft_body: "Hi Dana, pricing starts at a flat monthly fee. Avery" }), large: () => reviewerAnswer() });
    const r = await changeIntent(db, ownerCtx(w.ws), { replyId: id, intent: "question_objection" }, replyDeps(model).deps);
    expect(r.ok).toBe(true);
    expect((await replyRow(db, id)).intent).toBe("question_objection");
    const now = (await replyCards(db)).find((c) => c.replyId === id)!;
    expect(now.draft).not.toBe(card.draft);
    expect(now.decision).toBe("Answer the pricing question");
    expect(await count(db, "select count(*)::int as n from audit_log where action like 'reply.%' and detail::text like '%question_objection%'")).toBeGreaterThan(0);
  });

  // @spec: prompts/BP-15-replies.md "may add a suppression, never remove one"
  it("changing to not interested adds a suppression and closes the card", async () => {
    db = await openMemoryDb();
    const { w, id, deps, suppression } = await cardWithDraft(db);
    const r = await changeIntent(db, ownerCtx(w.ws), { replyId: id, intent: "not_interested" }, deps);
    expect(r.ok).toBe(true);
    expect(await suppression.isSuppressed(w.ws, { email: w.personEmail })).toBe(true);
    expect((await replyCards(db)).map((c) => c.replyId)).not.toContain(id);
  });

  // @spec: prompts/BP-15-replies.md "Away from opt-out: refused with the reason"
  it("changing away from an opt-out is refused with a reason and nothing changes", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    const id = await insertReply(db, w, { text: "Unsubscribe" });
    const { deps, suppression } = replyDeps();
    await handleReply(db, id, deps);
    const r = await changeIntent(db, ownerCtx(w.ws), { replyId: id, intent: "interested" }, deps);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/opt/i);
    expect((await replyRow(db, id)).intent).toBe("unsubscribe");
    expect(await suppression.isSuppressed(w.ws, { email: w.personEmail })).toBe(true);
    // the database also refuses a direct re-label away from an opt-out
    await expect(db.query("update replies set intent = 'interested' where id = $1", [id])).rejects.toThrow();
  });
});

describe("REPLY.ai.toggle", () => {
  // @spec: prompts/BP-15-replies.md "settings_local flag, audit"
  it("off by default; turning it on needs the data notice, sets the flag and audits; waiting replies are sorted by the next check", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    const id = await insertReply(db, w, { text: "This is timely, tell me more." });
    const model = happyModel("interested");
    const { deps } = replyDeps(model);
    await handleReply(db, id, deps);
    expect(model.requests).toHaveLength(0);
    expect((await setAiSorting(db, ownerCtx(w.ws), { on: true, noticeSeen: false })).ok).toBe(false);
    const before = await audits(db);
    expect((await setAiSorting(db, ownerCtx(w.ws), { on: true, noticeSeen: true })).ok).toBe(true);
    expect(await audits(db)).toBe(before + 1);
    expect(await count(db, "select count(*)::int as n from settings_local where value::text = 'true'")).toBeGreaterThan(0);
    // the next check sorts the waiting reply
    const { processCapturedReplies } = await import("@/lib/replies/handle");
    await processCapturedReplies(db, deps);
    expect(model.byTier("small")).toHaveLength(2);
    expect((await replyRow(db, id)).intent).toBe("interested");
  });

  // @spec: prompts/BP-15-replies.md "One founder per workspace (D118)"
  it("only the Owner can switch it", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    for (const role of ["admin", "member", "viewer"] as const) {
      expect((await setAiSorting(db, { role, ws: w.ws, actorId: null }, { on: true, noticeSeen: true })).ok, role).toBe(false);
    }
  });
});

describe("REPLY.thread / ALERT.open / STRIP.optouts", () => {
  // @spec: prompts/BP-15-replies.md "expand / open the reply card / who opted out and when"
  it("Show the thread lists earlier messages oldest first and writes nothing", async () => {
    db = await openMemoryDb();
    const { id } = await cardWithDraft(db);
    const before = await count(db, "select count(*)::int as n from audit_log");
    const t = await replyThread(db, id);
    expect(t.length).toBeGreaterThanOrEqual(2);
    expect(t[0].body).toBe(STEP1_BODY);
    expect(t[t.length - 1].body).toContain("This is timely");
    for (let i = 1; i < t.length; i++) expect(Date.parse(t[i].at)).toBeGreaterThanOrEqual(Date.parse(t[i - 1].at));
    expect(await count(db, "select count(*)::int as n from audit_log")).toBe(before);
  });

  // @spec: prompts/BP-15-replies.md "expand / open the reply card / who opted out and when"
  it("opening the alert for a positive reply leads to that reply card and marks the alert seen", async () => {
    db = await openMemoryDb();
    const { w, id } = await cardWithDraft(db);
    const alerts = await pendingReplyAlerts(db);
    const mine = alerts.find((a) => a.replyId === id);
    expect(mine).toBeDefined();
    const r = await markAlertSeen(db, ownerCtx(w.ws), { alertId: mine!.alertId });
    expect(r.ok).toBe(true);
    expect((await pendingReplyAlerts(db)).map((a) => a.replyId)).not.toContain(id);
    expect(await count(db, "select count(*)::int as n from notifications_outbox where read_at is not null")).toBeGreaterThan(0);
  });

  // @spec: prompts/BP-15-replies.md "expand / open the reply card / who opted out and when"
  it("the strip lists who opted out today and when, and opt-outs never appear as cards", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    const id = await insertReply(db, w, { text: "Take me off your list, thanks.", receivedAtMs: T0 });
    const { deps } = replyDeps();
    await handleReply(db, id, deps);
    const strip = await optOutsHandledToday(db, T0 + 5 * MIN, ZONE);
    expect(strip).toHaveLength(1);
    expect(strip[0].personName).toBe("Dana Reyes");
    expect(Date.parse(strip[0].at)).toBe(T0);
    expect((await replyCards(db)).map((c) => c.replyId)).not.toContain(id);
  });
});

describe("Pasted LinkedIn replies (BP-14 'They replied') go through the same triage", () => {
  // @spec: prompts/BP-15-replies.md "BP-14's pasted \"They replied\" goes through the same triage as founder input."
  it("a pasted positive reply becomes a card; a pasted 'stop' is suppressed", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    expect((await setAiSorting(db, ownerCtx(w.ws), { on: true, noticeSeen: true })).ok).toBe(true);
    const pos = await insertReply(db, w, { text: "Sounds good, happy to chat next week.", source: "manual" });
    const r = replyDeps(fakeAnthropic({ small: () => triageAnswer("meeting_request"), mid: () => drafterAnswer(), large: () => reviewerAnswer() }));
    await handleReply(db, pos, r.deps);
    expect((await replyCards(db)).map((c) => c.replyId)).toContain(pos);
    const w2 = await replyWorld(db, { domain: "ostara.example.com" });
    const stop = await insertReply(db, w2, { text: "stop", source: "manual" });
    await handleReply(db, stop, r.deps);
    expect(await r.suppression.isSuppressed(w2.ws, { email: w2.personEmail })).toBe(true);
  });
});
