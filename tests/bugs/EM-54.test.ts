// EM-54 (home BP-11): a DKIM key that is too short. The p= key length is read from the published
// key: below 1024 bits fails, 1024 warns, 2048 passes. A revoked key (empty p=) is not a pass.
import { describe, it, expect } from "vitest";
import { dkimKey, dohFixture, goodZone, testMessage } from "../support/bp11";
import { dkimKeyBits, evaluateDomain } from "@/lib/health/domain";

const withKey = (p: string) => dohFixture({ ...goodZone(), "google._domainkey.acme.example": { TXT: [`v=DKIM1; k=rsa; p=${p}`] } }).transport;

describe("EM-54 DKIM key length", () => {
  it("512/1024/2048 -> fail/warn/pass", async () => {
    expect([512, 1024, 2048].map((b) => dkimKeyBits(dkimKey(b as 512 | 1024 | 2048)))).toEqual([512, 1024, 2048]);
    const s = async (b: 512 | 1024 | 2048) => (await evaluateDomain({ fromAddress: "f@acme.example", doh: withKey(dkimKey(b)), testMessage: testMessage() })).dkim.status;
    expect([await s(512), await s(1024), await s(2048)]).toEqual(["fail", "warn", "pass"]);
  });

  it("a revoked key (empty p=) or an unreadable key is never a pass", async () => {
    for (const p of ["", "not-base64!!"]) {
      const v = await evaluateDomain({ fromAddress: "f@acme.example", doh: withKey(p), testMessage: testMessage() });
      expect({ p, s: v.dkim.status === "pass" }).toEqual({ p, s: false });
    }
  });
});
