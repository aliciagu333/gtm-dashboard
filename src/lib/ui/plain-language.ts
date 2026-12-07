/**
 * Plain-language mode (F-S9-09, D111). The preference is per user (user_settings, one row per
 * membership in v1); screens swap words through the BP-02 word list with term(key, mode).
 */
import type { PgClient } from "../db/client";
import type { TermMode } from "./terms";

/** The signed-in Owner's plain-language preference (v1: one founder per workspace). */
export async function readPlainLanguage(db: Pick<PgClient, "query">, ws: string): Promise<boolean> {
  const r = await db.query<{ p: boolean }>(
    `select u.plain_language as p from user_settings u join memberships m on m.id = u.membership_id
      where m.workspace_id = $1 and m.role = 'owner' and m.status <> 'removed' limit 1`,
    [ws],
  );
  return r.rows[0]?.p === true;
}

export const termMode = (plain: boolean): TermMode => (plain ? "plain" : "default");
