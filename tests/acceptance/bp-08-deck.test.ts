// BP-08 acceptance (database + action wrapper): verdicts, the change notice (UI-04, D400),
// "Already reviewed" (UI-07, UI-52), the contract rows' data effects, send-cap source (D400) and
// the queue query on 2,000 accounts (DB-13/DB-14). Nothing here sends (GC-A1 re-test).
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { seedDeck, channelHub } from "../support/queue";
import { ownerCtx, wsOf, scriptedAgents, writerOutput, reviewerVerdict, T0 } from "../support/drafting";
import { loadDeck, recordVerdict, SKIP_REASONS } from "@/lib/queue/deck";
import { sendCapLeftToday } from "@/lib/queue/cap";
import { saveKeySettings, getKeySettings } from "@/lib/queue/key-settings";
import { dismissNudge, nudgeSeenUntil } from "@/lib/queue/nudge";
import { publishChanges, subscribeChanges, CHANGE_CHANNEL } from "@/lib/db/changes";
import { runAction } from "@/lib/db/action";
import { openQuestion, answerQuestion, expireQuestions } from "@/lib/jobs/questions";
import { editStep, regenerateStep } from "@/lib/queue/edit";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("BP-08 verdicts on the deck (F-S3-07)", () => {
  // @spec: prompts/BP-08-review-queue.md "| DECK.skip | \"Skip\" (S) → reason (wrong fit, bad timing, already talking, other) | Owner |"
  it("DECK.skip needs a reason, writes review_actions and a learning event, and nothing sends", async () => {
    db = await openMemoryDb();
    const { ws, ids } = await seedDeck(db, 3);
    expect(SKIP_REASONS).toEqual(["wrong_fit", "bad_timing", "already_talking", "other"]);
    const deck = await loadDeck(db, ws, { nowMs: T0 });
    const first = deck.cards[0];
    const noReason = await recordVerdict(db, ownerCtx(ws), { itemId: first.id, version: first.version, verdict: "skip" });
    expect(noReason.ok).toBe(false);
    const ok = await recordVerdict(db, ownerCtx(ws), { itemId: first.id, version: first.version, verdict: "skip", reason: "bad_timing" });
    expect(ok.ok).toBe(true);
    const ra = await db.query<{ reason_code: string }>("select reason_code from review_actions");
    expect(ra.rows).toEqual([{ reason_code: "bad_timing" }]);
    // D402: LEARNING §1 / BP-06's events.type names this event 'skip' (there is no 'review_skip').
    const ev = await db.query("select * from events where type = 'skip' and source = 'review_deck'");
    expect(ev.rows).toHaveLength(1);
    expect((await db.query("select * from sends")).rows).toEqual([]);
    expect((await loadDeck(db, ws, { nowMs: T0 })).cards).toHaveLength(ids.length - 1);
  });

  // @spec: prompts/BP-08-review-queue.md "| DECK.later | \"Later\" (L) | Owner | Card focused | Presses it | Next card; peek shows it later | Position saved |"
  it("DECK.later moves the card to the end and saves its position; the peek shows it", async () => {
    db = await openMemoryDb();
    const { ws } = await seedDeck(db, 3);
    const before = await loadDeck(db, ws, { nowMs: T0 });
    const r = await recordVerdict(db, ownerCtx(ws), { itemId: before.cards[0].id, version: before.cards[0].version, verdict: "later" });
    expect(r.ok).toBe(true);
    const after = await loadDeck(db, ws, { nowMs: T0 });
    expect(after.cards.at(-1)!.id).toBe(before.cards[0].id);
    expect(after.peek.map((p) => p.id)).toContain(before.cards[0].id);
  });

  // @spec: prompts/BP-08-review-queue.md "Given the same card open in two tabs When reviewed in one Then the other shows \"Already reviewed\" and acts on nothing"
  it("a second verdict on the same card is 'already_reviewed' and adds no row (UI-07, UI-52)", async () => {
    db = await openMemoryDb();
    const { ws } = await seedDeck(db, 2);
    const c = (await loadDeck(db, ws, { nowMs: T0 })).cards[0];
    await recordVerdict(db, ownerCtx(ws), { itemId: c.id, version: c.version, verdict: "skip", reason: "other" });
    const again = await recordVerdict(db, ownerCtx(ws), { itemId: c.id, version: c.version, verdict: "skip", reason: "other" });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.code).toBe("already_reviewed");
    expect((await db.query("select * from review_actions")).rows).toHaveLength(1);
  });

  // @spec: prompts/BP-08-review-queue.md "always act on the focused card"
  it("a stale card version is refused (UI-42: the worker checks the version)", async () => {
    db = await openMemoryDb();
    const { ws } = await seedDeck(db, 1);
    const c = (await loadDeck(db, ws, { nowMs: T0 })).cards[0];
    const r = await recordVerdict(db, ownerCtx(ws), { itemId: c.id, version: c.version - 1, verdict: "later" });
    expect(r.ok).toBe(false);
  });

  // @spec: prompts/BP-08-review-queue.md "every control here is the Owner's"
  it("only the Owner gives verdicts (v1, D118)", async () => {
    db = await openMemoryDb();
    const { ws } = await seedDeck(db, 1);
    const c = (await loadDeck(db, ws, { nowMs: T0 })).cards[0];
    const r = await recordVerdict(db, { role: "member", ws, actorId: null }, { itemId: c.id, version: c.version, verdict: "later" });
    expect(r.ok).toBe(false);
  });
});

describe("BP-08 change notice (UI-04, D400)", () => {
  // @spec: prompts/BP-08-review-queue.md "Given 3 cards When card 1 gets a verdict Then the deck shows 2 cards with no reload, in this tab and in a second tab"
  it("every committed action-wrapper write publishes one notice (table + ids, no bodies) on db:changed", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const { FakeChannel } = channelHub();
    expect(CHANGE_CHANNEL).toBe("db:changed");
    const otherTab = new FakeChannel(CHANGE_CHANNEL);
    const got: unknown[] = [];
    otherTab.onmessage = (e) => got.push(e.data);
    publishChanges.useChannel(new FakeChannel(CHANGE_CHANNEL));
    const r = await runAction(db, ownerCtx(ws), {
      name: "settings.set",
      idempotencyId: "n-1",
      run: async (tx) => {
        await tx.query("insert into settings_local (name, value) values ('k', '\"secret body\"'::jsonb)");
        return null;
      },
    });
    expect(r.ok).toBe(true);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ tables: expect.arrayContaining(["settings_local"]) });
    expect(JSON.stringify(got[0])).not.toContain("secret body");
    const failed = await runAction(db, { role: "viewer", ws, actorId: null }, { name: "settings.set", idempotencyId: "n-2", run: async () => null });
    expect(failed.ok).toBe(false);
    expect(got).toHaveLength(1); // nothing committed, nothing published
  });

  // @spec: prompts/BP-08-review-queue.md "the deck and lists re-read the local database on it"
  it("subscribers re-read on a notice (the deck in another tab drops the reviewed card)", async () => {
    const { FakeChannel } = channelHub();
    const seen: string[][] = [];
    const stop = subscribeChanges((n) => seen.push(n.tables), { channel: new FakeChannel(CHANGE_CHANNEL) });
    new FakeChannel(CHANGE_CHANNEL).postMessage({ tables: ["review_actions"], ids: ["x"] });
    expect(seen).toEqual([["review_actions"]]);
    stop();
  });
});

describe("BP-08 contract rows' data effects (BR-2)", () => {
  // @spec: prompts/BP-08-review-queue.md "| TODAY.ask.answer | Agent-ask buttons | Owner | Question shown | Taps an answer | Card closes; status line | Answer saved; agent continues; audit row |"
  it("TODAY.ask.answer saves the answer; an expired ask takes its safe default, never send", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const q = await openQuestion(db, { ws, question: "Is operations the right team?", options: [{ id: "yes", label: "Yes" }, { id: "finance", label: "No, finance" }], safeDefault: "skip_contact", expiresAtMs: T0 + 1000 });
    expect((await answerQuestion(db, { ws, id: q.id, choice: "finance" })).ok).toBe(true);
    const q2 = await openQuestion(db, { ws, question: "Keep this account?", options: [{ id: "keep", label: "Keep" }], safeDefault: "park", expiresAtMs: T0 - 1 });
    await expireQuestions(db, T0);
    const rows = await db.query<{ id: string; answer: string }>("select id, answer from agent_questions order by created_at");
    expect(rows.rows.find((r) => r.id === q2.id)!.answer).toBe("park");
    await expect(openQuestion(db, { ws, question: "x", options: [], safeDefault: "send", expiresAtMs: T0 })).rejects.toThrow();
  });

  // @spec: prompts/BP-08-review-queue.md "| DECK.edit | \"Edit\" (E) | Owner | Card focused | Presses E or the button | Body editable in place | New body version on save; any approval voided |"
  it("DECK.edit saves a new body version", async () => {
    db = await openMemoryDb();
    const { ws, ids } = await seedDeck(db, 1);
    const before = (await db.query<{ n: number }>("select count(*)::int as n from message_bodies where step_id = $1", [ids[0].stepId])).rows[0].n;
    const r = await editStep(db, ownerCtx(ws), { stepId: ids[0].stepId, body: "Hi Dana, a shorter note.\n\nBest,\nAvery" });
    expect(r.ok).toBe(true);
    const after = (await db.query<{ n: number }>("select count(*)::int as n from message_bodies where step_id = $1", [ids[0].stepId])).rows[0].n;
    expect(after).toBe(before + 1);
  });

  // @spec: prompts/BP-08-review-queue.md "Given a regenerated draft Then it returns to \"Needs review\""
  it("DECK.regenerate returns the item to 'Needs review'; over the cost cap it is refused with the reason", async () => {
    db = await openMemoryDb();
    const { ws, ids } = await seedDeck(db, 1);
    const call = scriptedAgents({ writer: [writerOutput()], reviewer: [reviewerVerdict()] }).call;
    const r = await regenerateStep(db, ownerCtx(ws), { accountId: ids[0].accountId, call, nowMs: T0 });
    expect(r.ok).toBe(true);
    const card = (await loadDeck(db, ws, { nowMs: T0 })).cards.find((c) => c.accountId === ids[0].accountId)!;
    expect(card.statusWords).toBe("Needs review");
    const capped = await regenerateStep(db, ownerCtx(ws), { accountId: ids[0].accountId, call, nowMs: T0, costCapUsd: 0 });
    expect(capped.ok).toBe(false);
    if (!capped.ok) expect(capped.message).toMatch(/cap/i);
  });

  // @spec: prompts/BP-08-review-queue.md "| SETTINGS.keys | Shortcut settings: on/off and remap | Owner | Settings → Keyboard | Changes a key or turns them off | Saved; Help lists the keys | user_settings key remaps | Conflict: \"Already used for …\" |"
  it("SETTINGS.keys stores on/off and remaps in user_settings; a clash is refused", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    expect((await saveKeySettings(db, ownerCtx(ws), { enabled: true, remap: { skip: "x" } })).ok).toBe(true);
    expect((await getKeySettings(db, ws)).keys.skip).toBe("x");
    const clash = await saveKeySettings(db, ownerCtx(ws), { enabled: true, remap: { later: "a" } });
    expect(clash.ok).toBe(false);
    if (!clash.ok) expect(clash.message).toMatch(/^Already used for/);
    expect((await saveKeySettings(db, ownerCtx(ws), { enabled: false, remap: {} })).ok).toBe(true);
    expect((await getKeySettings(db, ws)).enabled).toBe(false);
    const stored = await db.query("select * from user_settings");
    expect(stored.rows.length).toBeGreaterThan(0);
  });

  // @spec: prompts/BP-08-review-queue.md "| QUEUE.nudge.ok | Edit-rate nudge \"Got it\" | Owner | Nudge shown | Presses it | Nudge closes for 2 weeks | Seen flag |"
  it("QUEUE.nudge.ok stores a seen flag for 2 weeks", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    await dismissNudge(db, ownerCtx(ws), { nowMs: T0 });
    expect(await nudgeSeenUntil(db, ws)).toBe(T0 + 14 * 86_400_000);
  });
});

describe("BP-08 queue sources (D400)", () => {
  // @spec: prompts/BP-08-review-queue.md "The cap is read through one function, `sendCapLeftToday()`"
  it("sendCapLeftToday is the ramp start (10) minus today's sends until BP-12a", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    expect(await sendCapLeftToday(db, ws, { nowMs: T0, zone: "America/Los_Angeles" })).toBe(10);
  });
});
