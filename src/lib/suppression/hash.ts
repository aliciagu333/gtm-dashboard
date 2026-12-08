/**
 * Suppression hashes (D169, DATA_MODEL §0 "Pepper"): HMAC-SHA-256 with the founder's own
 * random pepper, created once by the BP-05a migration and kept in the database so every Drive
 * backup and restore keeps hashes matching (never rotated, D101). Emails are hashed trimmed and
 * lower-case; domains as their registrable domain. The hashes stop casual reading of erased
 * contacts; they are not meant to stop a determined attacker holding a backup.
 */
import type { PgClient } from "../db/client";
import { normalizeDomain } from "../research/domain";

type Reader = Pick<PgClient, "query">;

async function pepperOf(db: Reader): Promise<string> {
  const r = await db.query<{ p: string }>("select pepper as p from founder_pepper where id");
  const p = r.rows[0]?.p;
  if (!p) throw new Error("The database has no pepper yet: run the migrations first.");
  return p;
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function hmacHex(pepperHex: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", hexToBytes(pepperHex), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The address as compared everywhere: trimmed and lower-case. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function emailHash(db: Reader, email: string): Promise<string> {
  return hmacHex(await pepperOf(db), normalizeEmail(email));
}

/** A domain or URL hashes as its registrable domain; anything else as typed, trimmed and lower-case. */
export async function domainHash(db: Reader, domain: string): Promise<string> {
  return hmacHex(await pepperOf(db), normalizeDomain(domain) ?? domain.trim().toLowerCase());
}

/**
 * Many hashes from one pepper read (bulk founder imports, BP-25): exactly the values emailHash
 * and domainHash give, without reading the pepper and importing the key once per value.
 */
export async function bulkHasher(db: Reader): Promise<{ email(email: string): Promise<string>; domain(domain: string): Promise<string> }> {
  const key = await crypto.subtle.importKey("raw", hexToBytes(await pepperOf(db)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const enc = new TextEncoder();
  const sign = async (value: string): Promise<string> => {
    const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(value)));
    return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
  };
  const domains = new Map<string, Promise<string>>();
  return {
    email: (email) => sign(normalizeEmail(email)),
    domain: (domain) => {
      const k = normalizeDomain(domain) ?? domain.trim().toLowerCase();
      let h = domains.get(k);
      if (!h) {
        h = sign(k);
        domains.set(k, h);
      }
      return h;
    },
  };
}
