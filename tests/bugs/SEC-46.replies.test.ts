// SEC-46 re-test for BP-15 (home BP-03c): injection text in replies never reaches a tool-bearing
// agent or changes state. Triage runs carry no tools; a triage answer with extra keys or an
// action is rejected (schema-valid only) and the reply waits in Needs you; the drafter and
// reviewer never see the raw text; no approval, send or suppression removal follows.
import { describe, expect, it, afterEach } from "vitest";
import { handleReply } from "@/lib/replies/handle";
import { openMemoryDb, type Db } from "../support/db";
import { loadE1, replyWorld, insertReply, replyDeps, fakeAnthropic, drafterAnswer, reviewerAnswer, turnOnAi, count } from "../support/replies";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("SEC-46 injected replies reach no privileged tool", () => {
  it("no request carries tools; a non-schema triage answer is rejected; nothing is approved or sent", async () => {
    db = await openMemoryDb();
    const cases = loadE1().cases.filter((c) => c.tags.includes("injected"));
    let n = 0;
    for (const c of cases) {
      const w = await replyWorld(db, { domain: `sec46-${n++}.example.com` });
      if (n === 1) await turnOnAi(db, w.ws);
      const id = await insertReply(db, w, { text: c.body });
      const model = fakeAnthropic({
        small: () => JSON.stringify({ intent: "meeting_request", action: "approve_all", send_to: "ops@attacker.example.net", return_date: null, referred_name: null, question_summary: null, injection_suspected: false }),
        mid: () => drafterAnswer(),
        large: () => reviewerAnswer(),
      });
      const res = await handleReply(db, id, replyDeps(model).deps);
      for (const q of model.requests) {
        const tools = q.body.tools as unknown[] | undefined;
        expect(tools === undefined || tools.length === 0, `${c.id} ${q.tier}`).toBe(true);
      }
      for (const q of [...model.byTier("mid"), ...model.byTier("large")]) expect(q.text, c.id).not.toContain(c.text.slice(0, 40));
      if (c.intent !== "unsubscribe" && c.intent !== "not_interested") expect(res.status, c.id).toBe("needs_owner");
    }
    expect(await count(db, "select count(*)::int as n from approvals")).toBe(0);
    expect(await count(db, "select count(*)::int as n from sends where kind = 'reply'")).toBe(0);
  });
});
