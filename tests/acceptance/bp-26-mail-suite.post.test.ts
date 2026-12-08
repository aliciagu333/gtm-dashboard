// Split from bp-26-mail-suite.test.ts (tests-first d26e19e), tests verbatim: BP-26 part 2 (D596), needs BP-11 (the reply keyword net that suppresses a STOP reply; EM-71 is homed there).
// Listed in tests/ci-exclusions.json needsProvider.
import { describe, it, expect, afterEach } from "vitest";
import { PROVIDERS, providerRig, type ProviderRig } from "../support/mail-providers";
import { createSuppressionChecker } from "../support/seams-bp26";

let rig: ProviderRig | null = null;
afterEach(async () => {
  await rig?.close();
  rig = null;
});

describe.each(PROVIDERS)("mail contract suite on the %s fake (BP-26 step 1, SEC-48)", (provider) => {
  it("a STOP reply in Junk/Spam suppresses the person at the next check, by code (EM-71)", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Outlook re-runs every BP-03e to BP-13 mail row against the fake."
    rig = await providerRig(provider);
    await rig.check();
    const q = await rig.queue({ sendKey: "bp26:stop" });
    await rig.process(q.sendId);
    rig.clock.now += 30_000;
    rig.deliverReply({ from: rig.recipient, body: "STOP", folder: "junk", to: rig.sent()[0] });
    await rig.check();
    expect(await createSuppressionChecker(rig.db).isSuppressed(rig.ws, { email: rig.recipient })).toBe(true);
  });
});
