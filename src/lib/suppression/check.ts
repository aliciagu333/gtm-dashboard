/**
 * The real suppression check (contract CT-1/suppression-check, GC-D3, DATA_MODEL §5
 * is_suppressed()). Callers pass raw addresses and domains; hashing with the founder's pepper
 * happens here. Suppression holds in every workspace of the founder (suppression_global has
 * no workspace_id, GC-D1). An email is also checked against its own domain.
 */
import type { PgClient } from "../db/client";
import type { SuppressionChecker, SuppressionTarget } from "../contracts/suppression";
import { emailHash, domainHash } from "./hash";
import { emailDomain } from "../research/domain";

type Reader = Pick<PgClient, "query">;

export async function isSuppressedTarget(db: Reader, target: SuppressionTarget): Promise<boolean> {
  const email = target.email?.trim() ? target.email : undefined;
  const domain = target.domain?.trim() ? target.domain : email ? (emailDomain(email) ?? email.split("@")[1]) : undefined;
  if (!email && !domain) throw new Error("A suppression check needs an email address or a domain.");
  const e = email ? await emailHash(db, email) : null;
  const d = domain ? await domainHash(db, domain) : null;
  const r = await db.query<{ s: boolean }>("select is_suppressed($1, $2) as s", [e, d]);
  return r.rows[0]?.s === true;
}

export function createSuppressionChecker(db: Reader): SuppressionChecker {
  return {
    async isSuppressed(_ws: string, target: SuppressionTarget): Promise<boolean> {
      return isSuppressedTarget(db, target);
    },
  };
}
