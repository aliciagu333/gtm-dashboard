// EM-52 (home BP-11): an SPF permerror. A real evaluator counts include/a/mx/exists/redirect
// lookups recursively and fails above 10, and fails on two v=spf1 records.
import { describe, it, expect } from "vitest";
import { dohFixture, goodZone, testMessage, type DnsZone } from "../support/bp11";
import { spfLookupCount, evaluateDomain } from "@/lib/health/domain";

describe("EM-52 SPF lookup count and duplicates", () => {
  it("11 lookups (nested) fails; 10 passes", async () => {
    const zone = (n: number): DnsZone => {
      const z: DnsZone = { ...goodZone(), "acme.example": { TXT: ["v=spf1 include:l1.acme.example ~all"] } };
      for (let i = 1; i < n; i++) z[`l${i}.acme.example`] = { TXT: [`v=spf1 include:l${i + 1}.acme.example ~all`] };
      z[`l${n}.acme.example`] = { TXT: ["v=spf1 ip4:192.0.2.9 ~all"] };
      return z;
    };
    expect(await spfLookupCount("acme.example", dohFixture(zone(10)).transport)).toEqual({ count: 10, error: null });
    expect(await spfLookupCount("acme.example", dohFixture(zone(11)).transport)).toMatchObject({ count: 11, error: "too_many" });
    expect((await evaluateDomain({ fromAddress: "a@acme.example", doh: dohFixture(zone(11)).transport, testMessage: testMessage() })).spf.status).toBe("fail");
  });

  it("two v=spf1 records fail; a loop of includes fails instead of hanging", async () => {
    const two = dohFixture({ ...goodZone(), "acme.example": { TXT: ["v=spf1 -all", "v=spf1 include:_spf.google.com ~all"] } }).transport;
    expect(await spfLookupCount("acme.example", two)).toMatchObject({ error: "multiple" });
    const loop = dohFixture({ ...goodZone(), "acme.example": { TXT: ["v=spf1 include:loop.acme.example ~all"] }, "loop.acme.example": { TXT: ["v=spf1 include:acme.example ~all"] } }).transport;
    const r = await spfLookupCount("acme.example", loop);
    expect(r.error).not.toBeNull();
  });

  it("an SPF lookup that fails is \"couldn't check\", not a pass or a permerror", async () => {
    const r = await spfLookupCount("acme.example", dohFixture(goodZone(), { fail: { "_spf.google.com": "server" } }).transport);
    expect(r.error).toBe("lookup_failed");
  });
});
