/**
 * The real legal identity reader (contract CT-W/legal-identity-read, home BP-07). Every footer is
 * rendered from this identity (GC-F1); an incomplete one (any required field blank) reads as null
 * and names what is missing, so nothing sends (GC-F2). BP-11 builds the form that saves it.
 */
import type { PgClient } from "../db/client";
import { LEGAL_IDENTITY_REQUIRED, type LegalIdentity, type LegalIdentityReader } from "../contracts/legal-identity";

type Reader = Pick<PgClient, "query">;

interface Row {
  sender_name: string;
  legal_entity: string;
  postal_address: string;
  privacy_url: string;
  reply_to_email: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function load(db: Reader, ws: string): Promise<Partial<LegalIdentity>> {
  if (!UUID.test(ws)) return {};
  const r = await db.query<Row>(
    "select sender_name, legal_entity, postal_address, privacy_url, reply_to_email from legal_identity where workspace_id::text = $1",
    [ws],
  );
  const x = r.rows[0];
  if (!x) return {};
  return {
    senderName: x.sender_name,
    companyName: x.legal_entity,
    postalAddress: x.postal_address,
    privacyUrl: x.privacy_url,
    replyToEmail: x.reply_to_email,
  };
}

/** Plain names, as the founder sees them (the same words the not-built provider uses). */
const PLAIN: Record<keyof LegalIdentity, string> = {
  senderName: "sender name",
  companyName: "company name",
  postalAddress: "postal address",
  privacyUrl: "privacy link",
  replyToEmail: "reply-to address",
};

const missingOf = (p: Partial<LegalIdentity>): string[] => LEGAL_IDENTITY_REQUIRED.filter((k) => (p[k] ?? "").trim() === "").map((k) => PLAIN[k]);

export function createLegalIdentityReader(db: Reader): LegalIdentityReader {
  return {
    async current(ws) {
      const p = await load(db, ws);
      return missingOf(p).length === 0 ? (p as LegalIdentity) : null;
    },
    async missing(ws) {
      return missingOf(await load(db, ws));
    },
  };
}
