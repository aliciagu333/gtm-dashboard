// EM-53 (home BP-11): a DKIM key is published but the provider never started signing. Signing is
// confirmed from a RECEIVED message (the founder's test to themselves): without a DKIM-Signature
// whose d= is the founder's own domain, DKIM is not a pass even though DNS has the key.
import { describe, it, expect } from "vitest";
import { dohFixture, goodZone, testMessage } from "../support/bp11";
import { evaluateDomain } from "@/lib/health/domain";

describe("EM-53 DKIM is confirmed from a received message, not DNS alone", () => {
  it("key in DNS but the message is signed by the provider's own domain (d=gmail.com): not a pass", async () => {
    const v = await evaluateDomain({
      fromAddress: "founder@acme.example",
      doh: dohFixture(goodZone()).transport,
      testMessage: testMessage({ dkimSignature: "v=1; a=rsa-sha256; d=gmail.com; s=20230601; h=from; bh=x; b=y" }),
    });
    expect(v.dkim.status).not.toBe("pass");
    expect(v.signingConfirmed).toBe(false);
  });

  it("key in DNS but no test message yet: \"Couldn't confirm signing\", never a pass", async () => {
    const v = await evaluateDomain({ fromAddress: "founder@acme.example", doh: dohFixture(goodZone()).transport, testMessage: null });
    expect(v.dkim.status).not.toBe("pass");
    expect(v.dkim.reason).toMatch(/couldn.t confirm signing/i);
    expect(v.overall).not.toBe("passes");
  });
});
