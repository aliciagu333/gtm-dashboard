// DB-38 (home BP-12a, also BP-15): a reply that stops a send between the gate and the claim
// makes the claim affect 0 rows, and the worker treats that as "not sent", never as success.
// The register asks for 1000 races; each race here seeds a fresh approved sequence through the
// full gate path, so it runs 100 races (D451); raise it if the run stays well under the timeout.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, setRamp, type GateWorld } from "../support/gate";
import { seedOutreach } from "../support/outreach";
import { sendStep } from "@/lib/send/dispatch";
import { GmailAdapter } from "@/lib/mail/gmail";
import type { FakeHttpRequest } from "@/fakes/gmail";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("DB-38 never sent after the account stopped", () => {
  it(
    "a reply lands while the worker is between its checks: never sent, 100 races",
    { timeout: 240_000 },
    async () => {
      w = await gateWorld();
      await setRamp(w.rig, 12);
      const rig = w.rig;
      const t = rig.fake.transport();
      for (let i = 0; i < 100; i++) {
        const o = await seedOutreach(rig.db, { approve: true, mailboxId: rig.mailboxId, company: `Co ${i}`, domain: `co${i}.example`, people: [{ email: `dana${i}@co${i}.example` }], steps: [{ channel: "email", dayOffset: 0 }] });
        let gets = 0;
        const replyAt = (i % 2) + 1; // land on the 1st or 2nd Gmail read, both before the send call
        const gmail = new GmailAdapter({
          transport: async (req: FakeHttpRequest) => {
            if (req.method === "GET" && ++gets === replyAt) {
              await rig.db.raw.query(
                `insert into replies (workspace_id, mailbox_id, person_id, account_id, gmail_message_id, thread_id, from_address, received_at, source)
                 values ($1, $2, $3, $4, $5, $6, $7, now(), 'gmail_check')`,
                [rig.ws, rig.mailboxId, o.people[0].id, o.accountId, `race-${i}`, `race-t-${i}`, o.people[0].email],
              );
            }
            return t(req);
          },
          getToken: () => rig.token,
          nowMs: () => rig.clock.now,
        });
        const before = rig.fake.sendCount();
        const r = await sendStep(rig.db, { stepId: o.steps[0].id }, w.deps({ gmail }));
        expect({ i, sent: rig.fake.sendCount() - before, reportedSent: r.result === "sent" }).toEqual({ i, sent: 0, reportedSent: false });
      }
    },
  );
});
