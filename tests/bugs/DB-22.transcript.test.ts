// DB-22 (re-test at BP-17): a pasted transcript stays in the on-device database (and so its Drive
// backup); the prefill makes no network call beyond the model call, and the transcript is never
// copied into events, audit or notifications.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, scriptedAgents } from "../support/drafting";
import { approverCtx } from "../support/approval";
import { seedMeeting, prefillOutput, HOUR } from "../support/meetings";
import { prefillOutcome } from "@/lib/meetings/outcome";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("DB-22 transcripts stay on the device", () => {
  it("no fetch; the text is not in events, audit_log or notifications_outbox", async () => {
    db = await openMemoryDb();
    const m = await seedMeeting(db, { startsAtMs: T0 + HOUR });
    const secret = "TRANSCRIPT-MARKER-7731 the CFO said the budget is approved";
    const realFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      throw new Error("no upload");
    }) as typeof fetch;
    try {
      const { call } = scriptedAgents({ qx: [{ text: "notes" }], outcome_prefill: [prefillOutput()] });
      expect((await prefillOutcome(db, approverCtx(m.ws), { meetingId: m.meetingId, text: secret, call, nowMs: T0 + 3 * HOUR })).ok).toBe(true);
    } finally {
      globalThis.fetch = realFetch;
    }
    expect(calls).toBe(0);
    for (const t of ["events", "audit_log", "notifications_outbox"]) {
      const rows = await db.query(`select * from ${t}`);
      expect(JSON.stringify(rows.rows), t).not.toContain("TRANSCRIPT-MARKER-7731");
    }
  });
});
