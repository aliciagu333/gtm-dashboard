/**
 * Recipient guard (JOB-11, rail BR-6). Outside production, a send may address only
 * an allowlisted test address (Alicia's own). This is the code path that keeps a
 * preview/staging build from ever emailing a real prospect.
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

export function assertAllowedRecipient(params: {
  appEnv: AppEnv;
  to: string;
  allowlist: string[];
}): void {
  const { appEnv, to, allowlist } = params;
  if (appEnv === "production") return;
  const allowed = new Set(allowlist.map((a) => a.toLowerCase()));
  if (!allowed.has(to.toLowerCase())) {
    throw new RecipientNotAllowedError(to);
  }
}
