// DB-63 (home BP-19): weekly periods are half-open (>= start and < end) in the founder's zone, so a
// send exactly at local midnight on Monday is counted once, in the new week (D544).
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { wsOf } from "../support/drafting";
import { weekBounds, contactedInPeriod } from "@/lib/learning/weekly";

const TZ = "America/Los_Angeles";
const MONDAY_MIDNIGHT = Date.parse("2026-12-14T08:00:00Z"); // 00:00 Monday Dec 14 in TZ

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("DB-63 half-open weekly periods", () => {
  it("week bounds are Monday 00:00 to the next Monday 00:00 in the founder's zone, end excluded", () => {
    const b = weekBounds(MONDAY_MIDNIGHT + 3_600_000, TZ);
    expect(b).toEqual({ startMs: MONDAY_MIDNIGHT, endMs: MONDAY_MIDNIGHT + 7 * 86_400_000 });
    const prev = weekBounds(MONDAY_MIDNIGHT - 1, TZ);
    expect(prev.endMs).toBe(MONDAY_MIDNIGHT);
    expect(weekBounds(MONDAY_MIDNIGHT, TZ).startMs).toBe(MONDAY_MIDNIGHT);
  });

  it("a send at exactly local midnight is counted in one week only", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const mb = (await db.query<{ id: string }>("insert into mailboxes (workspace_id, address, capture_status) values ($1, 'founder@lane.example.com', 'healthy') returning id", [ws])).rows[0].id;
    const acc = (await db.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, status) values ($1, 'midnight.example.com', 'in_sequence') returning id", [ws])).rows[0].id;
    await db.query(
      "insert into sends (workspace_id, mailbox_id, account_id, kind, status, send_key, message_id, recipient, sent_at) values ($1, $2, $3, 'first_touch', 'sent', 'sk-midnight', '<m-midnight@lane.example.com>', 'p@midnight.example.com', to_timestamp($4 / 1000.0))",
      [ws, mb, acc, MONDAY_MIDNIGHT],
    );
    const before = await contactedInPeriod(db, { ws, ...weekBounds(MONDAY_MIDNIGHT - 1, TZ) });
    const after = await contactedInPeriod(db, { ws, ...weekBounds(MONDAY_MIDNIGHT, TZ) });
    expect([before, after]).toEqual([0, 1]);
  });
});
