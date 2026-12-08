// BP-15 acceptance: reply alerts reach the Owner within 5 minutes (GC-J6, F-S5-03). While the
// app is open: an in-app alert and a browser notification within 60 s (BP-09's
// notifications_outbox). While it is closed: BP-03e's Reply watcher labels the thread
// "GTM ▸ Replied" and marks it important within 2 minutes, and the alert shows first when the app
// opens. Alerts carry no reply body (notifications_outbox payload, DATA_MODEL §3e) and survive a
// reload (DB-20/DB-21 rewritten for the browser, UI-53).
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, snapshot, reopen, type Db } from "../support/db";
import { replyWorld, insertReply, replyDeps, happyModel, ownerCtx, count, T0, MIN } from "../support/replies";
import { handleReply } from "@/lib/replies/handle";
import { setAiSorting } from "@/lib/replies/actions";
import { pendingReplyAlerts } from "@/lib/replies/alerts";
import { REPLY_WATCHER_SCRIPT, WATCHER_REPLIED_LABEL } from "@/lib/mail/watcher";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("BP-15 positive reply alerts (GC-J6, F-S5-03)", () => {
  // @spec: prompts/BP-15-replies.md "Given a positive reply while the app is open Then a browser notification and the in-app alert appear within 60 s"
  it("an interested or meeting reply writes an in-app and a browser alert within 60 s of capture, with no reply text in them", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    expect((await setAiSorting(db, ownerCtx(w.ws), { on: true, noticeSeen: true })).ok).toBe(true);
    const secret = "BODY-CANARY-77 can we talk Thursday";
    const id = await insertReply(db, w, { text: secret, receivedAtMs: T0 });
    const { deps } = replyDeps(happyModel("meeting_request"), { nowMs: T0 + 20_000 });
    const notified: unknown[] = [];
    const res = await handleReply(db, id, { ...deps, notifyBrowser: (n: unknown) => notified.push(n) });
    expect(res.alerted).toBe(true);
    const rows = await db.query<{ channel: string; payload: unknown; created_at: string | Date }>(
      "select channel, payload, created_at from notifications_outbox where payload::text like $1",
      [`%${id}%`],
    );
    const channels = rows.rows.map((r) => r.channel).sort();
    expect(channels).toEqual(["browser", "in_app"]);
    for (const r of rows.rows) {
      expect(JSON.stringify(r.payload)).not.toContain("BODY-CANARY-77");
      expect((typeof r.created_at === "string" ? Date.parse(r.created_at) : r.created_at.getTime()) - T0).toBeLessThanOrEqual(60_000);
    }
    expect(notified).toHaveLength(1);
    expect(JSON.stringify(notified[0])).not.toContain("BODY-CANARY-77");
  });

  // @spec: prompts/BP-15-replies.md "positive replies and meeting requests reach the Owner within 5 minutes"
  it("a not-interested or opt-out reply raises no positive alert", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    const id = await insertReply(db, w, { text: "Unsubscribe" });
    const { deps } = replyDeps();
    const res = await handleReply(db, id, deps);
    expect(res.alerted).toBe(false);
    expect((await pendingReplyAlerts(db)).map((a) => a.replyId)).not.toContain(id);
  });

  // @spec: prompts/BP-15-replies.md "Given the app closed with the Reply watcher installed Then the thread is labelled \"GTM ▸ Replied\" and marked important at the watcher's next run (≤2 min), and the alert shows first when the app opens (GC-J6, F-S5-03)."
  it("the Reply watcher labels and marks important at most every 2 minutes; on opening, the positive alert is first and survives a reload", async () => {
    expect(WATCHER_REPLIED_LABEL).toBe("GTM ▸ Replied");
    expect(REPLY_WATCHER_SCRIPT).toContain("markImportant");
    expect(REPLY_WATCHER_SCRIPT).toMatch(/everyMinutes\((1|2)\)/);

    db = await openMemoryDb();
    const w = await replyWorld(db);
    expect((await setAiSorting(db, ownerCtx(w.ws), { on: true, noticeSeen: true })).ok).toBe(true);
    const neutral = await insertReply(db, w, { text: "Who is this?", receivedAtMs: T0 });
    await handleReply(db, neutral, replyDeps(happyModel("unsure")).deps);
    const w2 = await replyWorld(db, { domain: "ostara.example.com" });
    const positive = await insertReply(db, w2, { text: "Yes, please send over the one-pager.", receivedAtMs: T0 + MIN });
    await handleReply(db, positive, replyDeps(happyModel("interested")).deps);

    // the app was closed: the alert must still be there when it opens again
    const dump = await snapshot(db);
    await db.close();
    db = await reopen(dump);
    const alerts = await pendingReplyAlerts(db);
    expect(alerts[0]?.replyId).toBe(positive);
    expect(await count(db, "select count(*)::int as n from notifications_outbox where read_at is null")).toBeGreaterThan(0);
  });
});
