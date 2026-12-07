// BP-03e acceptance: the DNS-over-HTTPS helper (dns.google/resolve) used by BP-06 and BP-11
// for MX, SPF, DMARC and DKIM checks from the browser. Fixtures are Google's DoH JSON shape
// (Status, Answer[].data; TXT strings arrive quoted and may be split into chunks).
import { describe, it, expect } from "vitest";
import { DOH_BASE, dohLookup, checkDomain, parseSpf, parseDmarc, parseDkim, parseMx, type DohTransport } from "@/lib/mail/dns";

const TXT = 16;
const MX = 15;
const answer = (name: string, type: number, data: string) => ({ name, type, TTL: 300, data });

const ZONE: Record<string, { Status: number; Answer?: ReturnType<typeof answer>[] }> = {
  "getonlane.com|MX": { Status: 0, Answer: [answer("getonlane.com.", MX, "10 alt1.aspmx.l.google.com."), answer("getonlane.com.", MX, "1 aspmx.l.google.com.")] },
  "getonlane.com|TXT": {
    Status: 0,
    Answer: [answer("getonlane.com.", TXT, '"google-site-verification=abc"'), answer("getonlane.com.", TXT, '"v=spf1 include:_spf.google.com " "~all"')],
  },
  "_dmarc.getonlane.com|TXT": { Status: 0, Answer: [answer("_dmarc.getonlane.com.", TXT, '"v=DMARC1; p=quarantine; rua=mailto:d@getonlane.com"')] },
  "google._domainkey.getonlane.com|TXT": { Status: 0, Answer: [answer("google._domainkey.getonlane.com.", TXT, '"v=DKIM1; k=rsa; p=MIIBIjANBgkq"')] },
  "selector1._domainkey.getonlane.com|TXT": { Status: 3 },
  "nomail.example|MX": { Status: 3 },
  "nomail.example|TXT": { Status: 3 },
  "_dmarc.nomail.example|TXT": { Status: 3 },
  "google._domainkey.nomail.example|TXT": { Status: 3 },
};

const seen: string[] = [];
const fixture: DohTransport = async (url) => {
  seen.push(url);
  const u = new URL(url);
  const key = `${u.searchParams.get("name")}|${u.searchParams.get("type")}`;
  return { status: 200, body: ZONE[key] ?? { Status: 3 } };
};

describe("BP-03e DoH helper: fixtures parse SPF, DMARC, DKIM and MX", () => {
  it("looks up through dns.google/resolve and parses a healthy domain", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "DoH fixtures parse SPF/DMARC/DKIM"
    expect(DOH_BASE).toBe("https://dns.google/resolve");
    const r = await checkDomain(fixture, "getonlane.com", { dkimSelectors: ["google", "selector1"] });
    expect(seen.every((u) => u.startsWith("https://dns.google/resolve?"))).toBe(true);
    expect(r.mx.map((m) => m.host)).toEqual(["aspmx.l.google.com", "alt1.aspmx.l.google.com"]);
    expect(r.spf).toEqual({ found: true, record: "v=spf1 include:_spf.google.com ~all", multiple: false });
    expect(r.dmarc.found).toBe(true);
    expect(r.dmarc.policy).toBe("quarantine");
    expect(r.dkim).toEqual([
      { selector: "google", found: true, record: "v=DKIM1; k=rsa; p=MIIBIjANBgkq" },
      { selector: "selector1", found: false, record: null },
    ]);
  });

  it("reports a domain with no mail records as missing, not as an error", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "DNS-over-HTTPS helper (`dns.google/resolve`) for MX, TXT (SPF, DMARC) and DKIM lookups"
    const r = await checkDomain(fixture, "nomail.example", { dkimSelectors: ["google"] });
    expect(r.mx).toEqual([]);
    expect(r.spf.found).toBe(false);
    expect(r.dmarc).toEqual({ found: false, policy: null, record: null });
    expect(r.dkim[0].found).toBe(false);
    const nx = await dohLookup(fixture, "nomail.example", "MX");
    expect(nx).toEqual({ ok: true, answers: [] });
    const down = await dohLookup(async () => ({ status: 503, body: {} }), "getonlane.com", "MX");
    expect(down.ok).toBe(false);
    const thrown = await dohLookup(async () => {
      throw new Error("offline");
    }, "getonlane.com", "MX");
    expect(thrown.ok).toBe(false);
  });

  it("parsers handle duplicates, missing policy and non-matching records", () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "DoH fixtures parse SPF/DMARC/DKIM"
    expect(parseSpf(['"v=spf1 -all"', '"v=spf1 include:x ~all"']).multiple).toBe(true);
    expect(parseSpf(['"hello"']).found).toBe(false);
    expect(parseDmarc(['"v=DMARC1; p=reject"']).policy).toBe("reject");
    expect(parseDmarc(['"v=DMARC1; rua=mailto:a@b"']).policy).toBe("none");
    expect(parseDmarc(['"v=spf1 -all"']).found).toBe(false);
    expect(parseDkim(['"v=DKIM1; p="']).found).toBe(false); // an empty p= means the key was revoked
    expect(parseMx(["5 b.example.", "5 a.example.", "1 c.example."]).map((m) => m.host)).toEqual(["c.example", "a.example", "b.example"]);
  });
});
