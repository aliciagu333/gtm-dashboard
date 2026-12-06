/**
 * Person-data masking for the run log (DATA_MODEL, bug DB-92). Emails and names that an agent
 * saw are never stored in the clear: they are hashed with SHA-256 (the same primitive the
 * backup checksums use) so a run can be attributed without holding a plaintext identity. Free
 * text that an agent sent or received is scrubbed of secrets and of any email address.
 */
import { sha256Hex } from "../backup/crypto";
import { redactSecrets } from "../diagnostics/redact";

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** A stable hash of a person value (email or name), normalised for case and surrounding space. */
export async function hashPerson(value: string): Promise<string> {
  const normalised = value.trim().toLowerCase();
  return sha256Hex(new TextEncoder().encode(normalised));
}

/** Hash a list of person values (emails, names) for the run log's person_ids column. */
export async function hashPeople(values: string[]): Promise<string[]> {
  return Promise.all(values.map(hashPerson));
}

/**
 * Mask arbitrary text before it is stored: drop secrets, then replace every email with its
 * hash so the stored string can still be matched to a person without revealing the address.
 */
export async function maskText(text: string): Promise<string> {
  const noSecrets = redactSecrets(text) as string;
  const emails = noSecrets.match(EMAIL_RE) ?? [];
  let out = noSecrets;
  for (const email of emails) {
    const hash = await hashPerson(email);
    out = out.split(email).join(`person:${hash}`);
  }
  return out;
}

/** Mask a whole JSON value: deep-redact secrets, then hash emails inside any string. */
export async function maskValue(value: unknown): Promise<unknown> {
  const noSecrets = redactSecrets(value);
  const walk = async (v: unknown): Promise<unknown> => {
    if (typeof v === "string") return maskText(v);
    if (Array.isArray(v)) return Promise.all(v.map(walk));
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v)) out[k] = await walk(val);
      return out;
    }
    return v;
  };
  return walk(noSecrets);
}
