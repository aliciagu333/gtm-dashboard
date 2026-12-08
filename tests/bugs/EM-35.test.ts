// EM-35 (BP-15): a reply from a different address still stops the account. Match chain:
// References/In-Reply-To → our Message-IDs → same thread → same domain as the account → otherwise
// a manual triage card. A domain match stops the account's sequence.
import { describe, expect, it, afterEach } from "vitest";
import { matchReplyAccount } from "@/lib/replies/match";
import { handleReply } from "@/lib/replies/handle";
import { openMemoryDb, type Db } from "../support/db";
import { replyWorld, insertReply, replyDeps, seedMailbox, seedSentEmail, stepStatus } from "../support/replies";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("EM-35 replies from another address", () => {
  it("matches by In-Reply-To, by thread, then by the account's domain; a stranger matches nothing", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    await seedSentEmail(db, w, await seedMailbox(db, w.ws));
    const byId = await matchReplyAccount(db, w.ws, { from: `colleague@${w.domain}`, threadId: "another-thread", inReplyTo: w.sentMessageId, references: [] });
    expect(byId).toEqual({ accountId: w.accountId, by: "message_id" });
    const byThread = await matchReplyAccount(db, w.ws, { from: "dana.reyes@personal.example.net", threadId: w.threadId, inReplyTo: null, references: [] });
    expect(byThread?.accountId).toBe(w.accountId);
    const byDomain = await matchReplyAccount(db, w.ws, { from: `ops@${w.domain.toUpperCase()}`, threadId: "fresh", inReplyTo: null, references: [] });
    expect(byDomain).toEqual({ accountId: w.accountId, by: "domain" });
    expect(await matchReplyAccount(db, w.ws, { from: "someone@unrelated.example.org", threadId: "fresh-2", inReplyTo: null, references: [] })).toBeNull();
  });

  it("a colleague's reply matched by domain stops the account's sequence", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    const id = await insertReply(db, w, { text: "I run support here, happy to talk.", from: `ops@${w.domain}`, personId: null });
    await handleReply(db, id, replyDeps().deps);
    expect(await stepStatus(db, w.steps.scheduled)).toBe("cancelled");
    expect(await stepStatus(db, w.steps.approved)).toBe("cancelled");
  });
});
