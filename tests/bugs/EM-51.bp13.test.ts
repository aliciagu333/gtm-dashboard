// EM-51 re-test (home BP-11): a personal @gmail.com sender has no Postmaster data and no DNS to
// configure; the health guard still works for it on the proxy signal alone.
import { describe, expect, it, afterEach } from "vitest";
import { runHealthCheck, complaintAction } from "@/lib/health/guard";
import { openMemoryDb, type Db } from "../support/db";
import { DAY, T0, seedMailbox, seedSends, wsOf } from "../support/optout";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("EM-51 gmail.com senders rely on the proxy (BP-13 re-test)", () => {
  it("a gmail.com mailbox gets a health result from its own sends and replies, never a Postmaster read", async () => {
    const d = (db = await openMemoryDb());
    const ws = await wsOf(d);
    const { mailboxId } = await seedMailbox(d, { address: "avery.founder@gmail.com" });
    await seedSends(d, mailboxId, 60, T0 - DAY);
    const r = await runHealthCheck(d, ws, { mailboxId, nowMs: T0 });
    expect(r.bounce).toBe("none");
    expect(r.complaint.source).toBe("proxy");
    expect(complaintAction({ sends30d: 60, spamLike30d: 0, spamLike7d: 0 }).rate).toBeNull();
  });
});
