/**
 * Legal identity (LEGAL.save, F-S4-08, GC-F2): the sender's legal name, postal address, privacy
 * link and retention period that every email footer carries. Nothing can send until it is
 * complete; the setup tracker and the send-readiness check link here to fix it.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionResult } from "../db/action";

export type LegalField = "legal_entity" | "postal_address" | "privacy_url" | "retention_months";

export interface LegalIdentityInput {
  legalEntity: string;
  postalAddress: string;
  privacyUrl: string;
  /** Months to keep prospect data; empty = 12 (FEATURES.md). */
  retentionMonths?: number | null;
  idempotencyId: string;
}

export interface LegalIdentity {
  legalEntity: string;
  postalAddress: string;
  privacyUrl: string;
  retentionMonths: number;
}

export const DEFAULT_RETENTION_MONTHS = 12;
/** Where the tracker and every send block send the founder to fix it. */
export const LEGAL_FIX_HREF = "/setup?step=legal";

const ALL_FIELDS: LegalField[] = ["legal_entity", "postal_address", "privacy_url", "retention_months"];

export const LEGAL_MESSAGES = {
  legal_entity: "Add your company's legal name.",
  postal_address: "Add a postal address. It goes in the footer of every email.",
  privacy_url: "Add a link to your privacy policy that starts with https://",
  retention_months: "Pick how long to keep prospect details: 1 to 120 months.",
} as const;

const blank = (s: unknown) => typeof s !== "string" || s.trim().length === 0;

function validate(i: LegalIdentityInput): true | string {
  if (blank(i.legalEntity) || i.legalEntity.trim().length > 300) return LEGAL_MESSAGES.legal_entity;
  if (blank(i.postalAddress) || i.postalAddress.trim().length > 500) return LEGAL_MESSAGES.postal_address;
  if (blank(i.privacyUrl) || !/^https:\/\/[^\s/]+\.[^\s]+$/i.test(i.privacyUrl.trim()) || i.privacyUrl.trim().length > 2000) {
    return LEGAL_MESSAGES.privacy_url;
  }
  const m = i.retentionMonths;
  if (m !== undefined && m !== null && (!Number.isInteger(m) || m < 1 || m > 120)) return LEGAL_MESSAGES.retention_months;
  return true;
}

type Reader = Pick<PgClient, "query">;

async function tableExists(db: Reader, name: string): Promise<boolean> {
  const r = await db.query<{ t: string | null }>("select to_regclass($1)::text as t", ["public." + name]);
  return !!r.rows[0]?.t;
}

export async function readLegalIdentity(db: Reader, ws: string): Promise<LegalIdentity | null> {
  if (!(await tableExists(db, "legal_identity"))) return null;
  const r = await db.query<{ legal_entity: string; postal_address: string; privacy_url: string; retention_months: number }>(
    "select legal_entity, postal_address, privacy_url, retention_months from legal_identity where workspace_id = $1",
    [ws],
  );
  const row = r.rows[0];
  if (!row) return null;
  return {
    legalEntity: row.legal_entity,
    postalAddress: row.postal_address,
    privacyUrl: row.privacy_url,
    retentionMonths: Number(row.retention_months),
  };
}

/** Which footer fields are still missing. No row = all of them. */
export async function legalIdentityStatus(db: Reader, ws: string): Promise<{ complete: boolean; missing: LegalField[] }> {
  const li = await readLegalIdentity(db, ws);
  if (!li) return { complete: false, missing: [...ALL_FIELDS] };
  const missing: LegalField[] = [];
  if (blank(li.legalEntity)) missing.push("legal_entity");
  if (blank(li.postalAddress)) missing.push("postal_address");
  if (blank(li.privacyUrl)) missing.push("privacy_url");
  if (!Number.isInteger(li.retentionMonths) || li.retentionMonths < 1) missing.push("retention_months");
  return { complete: missing.length === 0, missing };
}

/** LEGAL.save: writes (or updates) the workspace's legal identity, with one audit row. */
export async function saveLegalIdentity(db: Db, ctx: ActionContext, a: LegalIdentityInput): Promise<ActionResult<LegalIdentity>> {
  return runAction(db, ctx, {
    name: "legal.save",
    idempotencyId: a.idempotencyId,
    input: a,
    validate: (i) => validate(i as LegalIdentityInput),
    run: async (tx) => {
      const v: LegalIdentity = {
        legalEntity: a.legalEntity.trim(),
        postalAddress: a.postalAddress.trim(),
        privacyUrl: a.privacyUrl.trim(),
        retentionMonths: a.retentionMonths ?? DEFAULT_RETENTION_MONTHS,
      };
      await tx.query(
        `insert into legal_identity (workspace_id, legal_entity, postal_address, privacy_url, retention_months)
           values ($1, $2, $3, $4, $5)
         on conflict (workspace_id) do update set legal_entity = excluded.legal_entity, postal_address = excluded.postal_address,
           privacy_url = excluded.privacy_url, retention_months = excluded.retention_months`,
        [ctx.ws, v.legalEntity, v.postalAddress, v.privacyUrl, v.retentionMonths],
      );
      return v;
    },
  });
}
