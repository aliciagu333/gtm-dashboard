// EM-39 (home BP-12a, also BP-15): a reply recorded just after the gate check still stops the
// send: the worker aborts before the Gmail call.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, type GateWorld } from "../support/gate";
import { sendStep } from "@/lib/send/dispatch";
import { GmailAdapter } from "@/lib/mail/gmail";
import type { FakeHttpRequest } from "@/fakes/gmail";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("EM-39 reply/send race", () => {
  it("a reply recorded 1 s after the gate passed: the Gmail send call never happens", async () => {
    w = await gateWorld();
    const rig = w.rig;
    const o = w.o;
    const t = rig.fake.transport();
    let done = false;
    const gmail = new GmailAdapter({
      transport: async (req: FakeHttpRequest) => {
        if (!done && req.method === "GET") {
          done = true;
          await rig.db.raw.query(
            `insert into replies (workspace_id, mailbox_id, person_id, account_id, gmail_message_id, thread_id, from_address, received_at, source)
             values ($1, $2, $3, $4, 'em39', 'em39-t', $5, to_timestamp($6::double precision / 1000), 'gmail_check')`,
            [rig.ws, rig.mailboxId, o.people[0].id, o.accountId, o.people[0].email, rig.clock.now + 1000],
          );
        }
        return t(req);
      },
      getToken: () => rig.token,
      nowMs: () => rig.clock.now,
    });
    const r = await sendStep(rig.db, { stepId: o.steps[0].id }, w.deps({ gmail }));
    expect(r.result).not.toBe("sent");
    expect(rig.fake.callCount("messages.send")).toBe(0);
  });
});
