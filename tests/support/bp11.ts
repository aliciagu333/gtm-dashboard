// BP-11 tests-first helpers (tests-ahead draft, D441): DNS-over-HTTPS fixtures in Google's JSON
// resolver shape (BP-03e src/lib/mail/dns.ts reads exactly this), real RSA public keys of
// 512 / 1024 / 2048 bits for the DKIM key-length rule (EM-54), Gmail messages as BP-03e's
// adapter returns them, and a sourced claim for CASL proof. No network, no AI.
import { generateKeyPairSync } from "node:crypto";
import type { Db } from "./db";

type Answer = { name: string; type: number; data: string };
export type DnsZone = Record<string, { TXT?: string[]; MX?: string[] }>;

/** A DoH transport over a fixed zone. `fail` names that answer HTTP 500 (or throw for "network"). */
export function dohFixture(zone: DnsZone, opts: { fail?: Record<string, "server" | "network"> } = {}) {
  const calls: string[] = [];
  const transport = async (url: string): Promise<{ status: number; body: unknown }> => {
    calls.push(url);
    const u = new URL(url);
    const name = (u.searchParams.get("name") ?? "").replace(/\.$/, "").toLowerCase();
    const type = (u.searchParams.get("type") ?? "TXT") as "TXT" | "MX";
    const f = opts.fail?.[name];
    if (f === "network") throw new TypeError("Failed to fetch");
    if (f === "server") return { status: 500, body: {} };
    const rec = zone[name];
    const list = rec?.[type];
    if (!rec || !list) return { status: 200, body: { Status: 3 } };
    const answers: Answer[] = list.map((data) => ({ name: name + ".", type: type === "TXT" ? 16 : 15, data: type === "TXT" ? JSON.stringify(data) : data }));
    return { status: 200, body: { Status: 0, Answer: answers } };
  };
  return { transport, calls };
}

/** The base64 SubjectPublicKeyInfo of a fresh RSA key, as published in a DKIM p= tag. */
export function rsaPublicKeyB64(bits: 512 | 1024 | 2048): string {
  const { publicKey } = generateKeyPairSync("rsa", { modulusLength: bits });
  return publicKey.export({ type: "spki", format: "der" }).toString("base64");
}

const KEYS = new Map<number, string>();
export function dkimKey(bits: 512 | 1024 | 2048): string {
  if (!KEYS.has(bits)) KEYS.set(bits, rsaPublicKeyB64(bits));
  return KEYS.get(bits)!;
}

/** A domain whose records all pass: one SPF record (Google), a 2048-bit key at "google", DMARC p=none. */
export function goodZone(domain = "acme.example"): DnsZone {
  return {
    [domain]: { TXT: ["v=spf1 include:_spf.google.com ~all"], MX: ["1 smtp.google.com."] },
    "_spf.google.com": { TXT: ["v=spf1 include:_netblocks.google.com ~all"] },
    "_netblocks.google.com": { TXT: ["v=spf1 ip4:35.190.247.0/24 ~all"] },
    [`google._domainkey.${domain}`]: { TXT: [`v=DKIM1; k=rsa; p=${dkimKey(2048)}`] },
    [`_dmarc.${domain}`]: { TXT: ["v=DMARC1; p=none; rua=mailto:dmarc@" + domain] },
  };
}

/** The founder's test message to themselves as BP-03e's adapter returns it (lower-case headers). */
export function testMessage(opts: { from?: string; dkimSignature?: string | null; authResults?: string } = {}) {
  const from = opts.from ?? "Alicia <founder@acme.example>";
  const headers: Record<string, string> = {
    from,
    to: "founder@acme.example",
    subject: "Test from your GTM dashboard",
    "message-id": "<gtm.test-1@acme.example>",
  };
  if (opts.dkimSignature !== null) {
    headers["dkim-signature"] =
      opts.dkimSignature ?? "v=1; a=rsa-sha256; c=relaxed/relaxed; d=acme.example; s=google; h=from:to:subject:date:message-id:list-unsubscribe; bh=abc=; b=def=";
  }
  if (opts.authResults) headers["authentication-results"] = opts.authResults;
  return { id: "m-test-1", threadId: "t-test-1", labelIds: ["INBOX"], internalDateMs: 0, headers, snippet: "" };
}

/** A sourced claim (BP-03b tables) to record as a Canadian recipient's CASL proof. */
export async function seedClaim(db: Db, ws: string, quote = "Contact us for partnerships at our published address"): Promise<string> {
  const sourceId = globalThis.crypto.randomUUID();
  const claimId = globalThis.crypto.randomUUID();
  await db.raw.query(
    `insert into sources (id, workspace_id, url, publisher, kind, host, provenance, outcome, snapshot_text, content_hash, fetched_at)
     values ($1, $2, 'https://north.example/contact', 'North', 'web_page', 'north.example', 'user', 'ok', $3, 'h1', now())`,
    [sourceId, ws, quote],
  );
  await db.raw.query(
    `insert into evidence_claims (id, workspace_id, subject, claim_text, quote, source_id, stated_or_inferred, excerpt_found, quote_start, quote_end, checked_at)
     values ($1, $2, 'north.example', 'Address published for business contact', $3, $4, 'stated', true, 0, 10, now())`,
    [claimId, ws, quote.split(" ").slice(0, 10).join(" "), sourceId],
  );
  return claimId;
}
