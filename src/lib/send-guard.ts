/**
 * Recipient guard (JOB-11, rail BR-6). Outside production, a send may address only
 * an allowlisted test address (Alicia's own). This is the code path that keeps a
 * preview/staging build from ever emailing a real prospect.
 *
 * DB-75 (BP-09b, D422): on every deployed site (staging and production), which talk to real
 * Gmail, a recipient at a reserved test domain (RFC 2606: example.com/.org/.net, *.test,
 * *.invalid, *.localhost) is refused even if allowlisted, so seed or sample data never goes
 * out. Local development keeps sending to those addresses, but only to the fake Gmail.
 */
import type { AppEnv } from "./env";

export class RecipientNotAllowedError extends Error {
  readonly to: string;
  constructor(to: string) {
    super(`recipient ${to} is not on the non-production test-recipient allowlist`);
    this.name = "RecipientNotAllowedError";
    this.to = to;
  }
}

/** The RFC 2606 reserved domains seed, sample and fake data use (DB-75). */
const RESERVED_RECIPIENT = /@([a-z0-9-]+\.)*(example\.(com|org|net)|test|invalid|localhost)$/i;

export function isReservedRecipient(to: string): boolean {
  return RESERVED_RECIPIENT.test(to.trim());
}

/** A seed/sample (reserved-domain) recipient on a deployed site (DB-75). */
export class ReservedRecipientError extends RecipientNotAllowedError {
  constructor(to: string) {
    super(to);
    this.name = "ReservedRecipientError";
    this.message = `recipient ${to} is a reserved test address and is never sent to from a deployed site`;
  }
}

export function assertAllowedRecipient(params: {
  appEnv: AppEnv;
  to: string;
  allowlist: string[];
}): void {
  const { appEnv, to, allowlist } = params;
  if (appEnv !== "production") {
    const allowed = new Set(allowlist.map((a) => a.toLowerCase()));
    if (!allowed.has(to.toLowerCase())) {
      throw new RecipientNotAllowedError(to);
    }
  }
  if (appEnv !== "development" && isReservedRecipient(to)) {
    throw new ReservedRecipientError(to);
  }
}
