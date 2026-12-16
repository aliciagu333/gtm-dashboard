/**
 * Enterprise seller (F-S6-05, archetype E, D605): the founder sells to enterprise customers
 * (`product_profile.customer_segment = 'enterprise'`) or is in a regulated market
 * (`workspaces.regulated`). The one function every reader uses.
 */
import type { PgClient } from "../db/client";

export async function isEnterpriseSeller(db: Pick<PgClient, "query">, ws: string): Promise<boolean> {
  const r = await db.query<{ e: boolean }>(
    "select (coalesce(product_profile->>'customer_segment', '') = 'enterprise' or regulated) as e from workspaces where id = $1",
    [ws],
  );
  return r.rows[0]?.e === true;
}
