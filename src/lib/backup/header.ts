/**
 * The backup header (F-S8-11, D640, D644): the facts a restore needs before it opens anything.
 * The backup itself is a full copy of the database, so settings_local (and with it the company
 * sign-in rule) travels inside it; the header lets a restored device re-set its sign-in mirror.
 */
import type { Db } from "../db/open";
import { readDomainRestriction } from "../auth/domain";

export interface BackupHeader {
  schema_version: number;
  domain_restriction: string | null;
}

export async function buildBackupHeader(db: Db): Promise<BackupHeader> {
  return { schema_version: await db.schemaVersion(), domain_restriction: await readDomainRestriction(db) };
}
