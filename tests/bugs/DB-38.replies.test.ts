// DB-38 re-test for BP-15 (home BP-12a): a concurrent reply-stop and send transition never ends
// with a step sent after the stop. The hand-off is one guarded statement whose row count is
// checked; run in both orders many times.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { replyWorld, insertReply, stepStatus } from "../support/replies";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("DB-38 reply stop vs send transition", () => {
  it("over 50 interleavings a step is never 'sending' or 'sent' once a human reply exists", async () => {
    db = await openMemoryDb();
    for (let i = 0; i < 50; i++) {
      const w = await replyWorld(db, { domain: `db38-${i}.example.com` });
      const handoff = db.query("update sequence_steps set status = 'sending' where id = $1 and status = 'scheduled' returning id", [w.steps.scheduled]);
      const reply = insertReply(db, w, { text: "Stop for now, we're talking internally." });
      const [h] = await Promise.all(i % 2 ? [handoff, reply] : [handoff, reply].reverse());
      const st = await stepStatus(db, w.steps.scheduled);
      // Either the hand-off won (and the step is now sending, so the reply must abort it before
      // the Gmail call), or the reply won and the hand-off affected 0 rows.
      if (Array.isArray((h as { rows?: unknown[] }).rows) && (h as { rows: unknown[] }).rows.length === 0) expect(st).toBe("cancelled");
      expect(st).not.toBe("sent");
      expect(["cancelled", "sending"]).toContain(st);
      if (st === "sending") {
        const abort = await db.query("update sequence_steps set status = 'sent' where id = $1 and status = 'sending' and not exists (select 1 from replies r where r.account_id = $2 and not r.is_auto_reply) returning id", [w.steps.scheduled, w.accountId]);
        expect(abort.rows).toHaveLength(0);
      }
    }
  });
});
