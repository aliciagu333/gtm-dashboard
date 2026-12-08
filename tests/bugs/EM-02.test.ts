// EM-02 (BP-13): a 200 from Gmail means accepted, not delivered. A DSN for that Message-ID marks
// the send bounced (bounce_kind, bounced_at) and the mailbox's bounce count updates.
import { describe, expect, it, afterEach } from "vitest";
import { readBounces } from "@/lib/bounces/read";
import { healthCounts } from "@/lib/health/guard";
import { openMemoryDb, type Db } from "../support/db";
import { HOUR, T0, dsn, seedMailbox, seedSends, wsOf } from "../support/optout";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("EM-02 accepted is not delivered", () => {
  it("a DSN downgrades an accepted send to bounced and the bounce rate counts it", async () => {
    const d = (db = await openMemoryDb());
    const ws = await wsOf(d);
    const { mailboxId } = await seedMailbox(d);
    const [s] = await seedSends(d, mailboxId, 1, T0 - 2 * HOUR, { to: "jo@acme.example" });
    expect((await healthCounts(d, mailboxId, T0)).bounces7d).toBe(0);
    await readBounces(d, ws, { messages: [{ id: "g1", raw: dsn({ messageId: s.messageId, to: "jo@acme.example", status: "5.2.2" }), labelIds: ["INBOX"] }], nowMs: T0 });
    const row = await d.query<{ bounce_kind: string | null; bounced_at: string | null }>("select bounce_kind, bounced_at from sends where id = $1", [s.id]);
    expect(row.rows[0].bounce_kind).toBe("soft");
    expect(row.rows[0].bounced_at).not.toBeNull();
    const c = await healthCounts(d, mailboxId, T0);
    expect(c).toMatchObject({ sends7d: 1, bounces7d: 1, hardBounces24h: 0 });
  });
});
