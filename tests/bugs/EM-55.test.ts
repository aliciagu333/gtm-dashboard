// EM-55 (home BP-11): DMARC alignment misjudged. Relaxed alignment of the DKIM d= (or SPF domain)
// with the From domain: a subdomain of the same organisational domain aligns; another domain
// does not. p=none passes with a note; a missing record warns.
import { describe, it, expect } from "vitest";
import { dkimKey, dohFixture, goodZone, testMessage, type DnsZone } from "../support/bp11";
import { evaluateDomain } from "@/lib/health/domain";

const run = (zone: DnsZone, sig: string) =>
  evaluateDomain({ fromAddress: "founder@acme.example", doh: dohFixture(zone).transport, testMessage: testMessage({ dkimSignature: sig }) });

describe("EM-55 DMARC alignment", () => {
  it("aligned (same domain), aligned (relaxed subdomain), unaligned, p=none, missing", async () => {
    const z = goodZone();
    z["google._domainkey.mail.acme.example"] = { TXT: [`v=DKIM1; k=rsa; p=${dkimKey(2048)}`] };
    z["google._domainkey.other.example"] = { TXT: [`v=DKIM1; k=rsa; p=${dkimKey(2048)}`] };
    expect((await run(z, "v=1; d=acme.example; s=google; h=from; bh=x; b=y")).dmarc.status).toBe("pass");
    expect((await run(z, "v=1; d=mail.acme.example; s=google; h=from; bh=x; b=y")).dmarc.status).toBe("pass");
    expect((await run(z, "v=1; d=other.example; s=google; h=from; bh=x; b=y")).dmarc.status).toBe("fail");
    const none = await run(z, "v=1; d=acme.example; s=google; h=from; bh=x; b=y");
    expect(none.dmarc.reason).toMatch(/p=none|monitor/i);
    const missing = { ...goodZone() };
    delete missing["_dmarc.acme.example"];
    expect((await run(missing, "v=1; d=acme.example; s=google; h=from; bh=x; b=y")).dmarc.status).toBe("warn");
  });
});
