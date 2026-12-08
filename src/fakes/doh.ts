/**
 * Fake DNS-over-HTTPS resolver for e2e (BP-11). It answers in Google's JSON resolver shape (the
 * one BP-03e's src/lib/mail/dns.ts reads) from a fixed zone for the founder's domain, so the
 * sending-health step runs offline and deterministically. Loaded with import() only when
 * Playwright set window.__GTM_E2E__ outside a production build; never part of the real path.
 *
 * Zones: "pass" (one SPF record, a 2048-bit key at selector "google", DMARC p=none),
 * "two_spf" (the same plus a second SPF record: SPF fails) and "doh_down" (every lookup fails
 * as when the resolver is unreachable). Also builds the founder's test message as BP-03e's
 * adapter returns it, signed (DKIM-Signature d=domain s=google) or unsigned.
 */
import type { DohTransport } from "@/lib/mail/dns";

export type FakeDnsZone = "pass" | "two_spf" | "doh_down";

/** A real 2048-bit RSA public key (SubjectPublicKeyInfo, base64), as published in a DKIM p= tag. */
const DKIM_KEY_2048 =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA6w5G4TdvCmK1jBXFJ1wLr1lB34kLHZLEidgqApdKooozk1yBzdYcq0fKMOLuXMps8bA47L6R/+kt/FYHsQc1iEywFzclRCk9S11HQioh3xfheSkPrxIheiRujcm6Y+FWQNpgsjHERyIRf/9HsCpJhbbYAks1i63yALCOXKerBChbWZVqk1OelWAzDh23wVWtZbia6H7AIsujQWPe8wVvJBCVIlreuwUb3imX3RDwU+L1Es1Mcz9ZL7YBD9Id+KWEVe3UoM6vOHmfUA6u/I3WgmB+/JF2ZB9jakfYtRtEgGqDboNLVlKynguZdBsyF7YnNPPOdUKRumVSm3uMf2k8vQIDAQAB";

type Zone = Record<string, { TXT?: string[]; MX?: string[] }>;

function zoneFor(kind: FakeDnsZone, domain: string): Zone {
  const zone: Zone = {
    [domain]: { TXT: ["v=spf1 include:_spf.google.com ~all"], MX: ["1 smtp.google.com."] },
    "_spf.google.com": { TXT: ["v=spf1 include:_netblocks.google.com ~all"] },
    "_netblocks.google.com": { TXT: ["v=spf1 ip4:35.190.247.0/24 ~all"] },
    [`google._domainkey.${domain}`]: { TXT: [`v=DKIM1; k=rsa; p=${DKIM_KEY_2048}`] },
    [`_dmarc.${domain}`]: { TXT: [`v=DMARC1; p=none; rua=mailto:dmarc@${domain}`] },
  };
  if (kind === "two_spf") zone[domain] = { ...zone[domain], TXT: ["v=spf1 include:_spf.google.com ~all", "v=spf1 include:mailgun.org ~all"] };
  return zone;
}

/** A DoH transport over the fake zone for `domain`. */
export function fakeDohTransport(kind: FakeDnsZone, domain: string): DohTransport {
  const zone = zoneFor(kind, domain.toLowerCase());
  return async (url: string) => {
    if (kind === "doh_down") throw new TypeError("Failed to fetch");
    const u = new URL(url);
    const name = (u.searchParams.get("name") ?? "").replace(/\.$/, "").toLowerCase();
    const type = (u.searchParams.get("type") ?? "TXT") as "TXT" | "MX";
    const list = zone[name]?.[type];
    if (!list) return { status: 200, body: { Status: 3 } };
    const Answer = list.map((data) => ({ name: `${name}.`, type: type === "TXT" ? 16 : 15, data: type === "TXT" ? JSON.stringify(data) : data }));
    return { status: 200, body: { Status: 0, Answer } };
  };
}

/** The founder's test email to themselves, with lower-case header names (BP-03e adapter shape). */
export function fakeTestMessage(kind: "signed" | "unsigned", founderEmail: string): { headers: Record<string, string> } {
  const domain = founderEmail.split("@")[1] ?? "";
  const headers: Record<string, string> = {
    from: founderEmail,
    to: founderEmail,
    subject: "Test from your GTM dashboard",
    "message-id": `<gtm.test-1@${domain}>`,
  };
  if (kind === "signed") {
    headers["dkim-signature"] = `v=1; a=rsa-sha256; c=relaxed/relaxed; d=${domain}; s=google; h=from:to:subject:date:message-id; bh=abc=; b=def=`;
  }
  return { headers };
}
