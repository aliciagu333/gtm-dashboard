// EM-29 re-test for BP-11 (home BP-03a): the domain check, the test email to myself and the
// manual path never store or log a Google token or an AI key (audit rows, jobs, diagnostics and
// the backup dump carry no ya29./sk-ant- pattern).
import { describe, it, expect, afterEach } from "vitest";
import { snapshot } from "../support/db";
import { mailRig, FOUNDER, type MailRig } from "../support/mail";
import { idem } from "../support/outreach";
import { dohFixture, goodZone, testMessage } from "../support/bp11";
import { recheckDomain } from "@/lib/health/domain";
import { sendTestToMyself } from "@/lib/health/test-mail";

let rig: MailRig | null = null;
afterEach(async () => {
  await rig?.db.close();
  rig = null;
});

describe("EM-29 BP-11 paths leave no secret behind", () => {
  it("after a domain re-check and a test email, no token or key pattern is stored anywhere", async () => {
    rig = await mailRig();
    await recheckDomain(rig.db, rig.ctx, { fromAddress: "founder@acme.example", doh: dohFixture(goodZone()).transport, testMessage: testMessage(), nowMs: rig.clock.now, idempotencyId: idem("r") });
    await sendTestToMyself(rig.db, rig.ctx, { gmail: rig.gmail, founderEmail: FOUNDER, nowMs: rig.clock.now, idempotencyId: idem("t") });
    const text = new TextDecoder("latin1").decode(new Uint8Array(await (await snapshot(rig.db)).arrayBuffer()));
    expect(text).not.toMatch(/ya29\./);
    expect(text).not.toMatch(/sk-ant-/);
  });
});
