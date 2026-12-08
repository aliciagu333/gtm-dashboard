// EM-45 re-test for BP-15 (home BP-13): an opt-out reply is never missed. "Take me off your list"
// is suppressed whether the model labels it not_interested, unsubscribe or anything else, and
// a not_interested label suppresses too (any negative label stops the sequence anyway). The net
// is BP-11's detectOptOut({ subject, body }) (tests-ahead alignment with origin/tests-ahead/bp-11).
import { describe, expect, it, afterEach } from "vitest";
import { handleReply } from "@/lib/replies/handle";
import { detectOptOut } from "../support/replies-upstream";
import { openMemoryDb, type Db } from "../support/db";
import { replyWorld, insertReply, replyDeps, happyModel, turnOnAi, stepStatus, type ReplyIntent } from "../support/replies";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("EM-45 opt-out via reply", () => {
  it("the code net (BP-11's detectOptOut, extended by BP-13) catches the fixture phrase with no model", () => {
    expect(detectOptOut({ subject: "Re: Support onboarding at your team", body: "take me off your list" }).optOut).toBe(true);
  });

  it("'take me off your list' is suppressed whatever the model label", async () => {
    db = await openMemoryDb();
    let n = 0;
    for (const label of ["not_interested", "unsubscribe", "interested", "unsure"] as ReplyIntent[]) {
      const w = await replyWorld(db, { domain: `em45-${n++}.example.com` });
      if (n === 1) await turnOnAi(db, w.ws);
      const id = await insertReply(db, w, { text: "take me off your list" });
      const { deps, suppression } = replyDeps(happyModel(label));
      await handleReply(db, id, deps);
      expect(await suppression.isSuppressed(w.ws, { email: w.personEmail }), label).toBe(true);
      expect(await stepStatus(db, w.steps.scheduled), label).toBe("cancelled");
    }
  });
});
