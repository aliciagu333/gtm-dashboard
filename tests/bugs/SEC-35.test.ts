// SEC-35 (home BP-19, browser rewrite D545): twenty denied wrapper calls in a minute and a Gmail
// disconnect leave audit rows and raise an in-app notification for the signed-in founder through
// BP-09's channel, with no message body in it.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { wsOf } from "../support/drafting";
import { count } from "../support/approval";
import { runAction } from "../../src/lib/db/action";
import { recordSecurityEvent, checkSecurityThresholds, DENIAL_THRESHOLD } from "@/lib/security/alerts";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("SEC-35 security events are audited and raise a notification", () => {
  it("20 denials in a minute plus a disconnect: audit rows and one notification each, no bodies", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    expect(DENIAL_THRESHOLD).toBeLessThanOrEqual(20);
    for (let i = 0; i < 20; i++) {
      const r = await runAction(db, { role: "viewer", ws }, { name: "settings.set", idempotencyId: `deny-${i}`, run: async () => null });
      expect(r).toMatchObject({ ok: false, code: "forbidden" });
    }
    expect(await count(db, "select * from audit_log where action like '%denied%'")).toBe(20);
    await recordSecurityEvent(db, { ws, kind: "gmail_disconnect" });
    expect(await count(db, "select * from audit_log where action like '%disconnect%'")).toBe(1);
    await checkSecurityThresholds(db, { ws });
    await checkSecurityThresholds(db, { ws });
    const n = await db.query<{ type: string; channel: string; payload: Record<string, unknown> }>(
      "select type, channel, payload from notifications_outbox where type like 'security%'",
    );
    const types = n.rows.filter((r) => r.channel === "in_app").map((r) => r.type).sort();
    expect(types).toEqual(["security.denials", "security.disconnect"]);
    for (const r of n.rows) expect(Object.keys(r.payload)).not.toContain("body");
  });
});
