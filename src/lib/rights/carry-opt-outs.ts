/**
 * Opt-outs and erasures made on this device go with it when a restore puts another copy of the
 * database in place (D275, DB-101). Hashes match only where the secret is the same; when it isn't,
 * the opted-out people still listed here are found by address and added under the new copy's secret.
 * Held in memory between closing the old database and opening the new one, never stored.
 */
import type { PgClient } from "../db/client";
import type { Db } from "../db/open";
import { bulkHasher } from "../suppression/hash";
import { suppressIn } from "../suppression/suppress";
import type { SuppressionReason } from "../contracts/suppression";
import { erasuresOf, insertKept, readPepper, suppressionRows, type KeptErasure, type KeptSuppression } from "./keep-store";

export interface CarriedOptOuts {
  pepper: string | null;
  suppression: KeptSuppression[];
  erasures: KeptErasure[];
  people: { email?: string; domain?: string; reason: string }[];
}

export async function carriedOptOuts(db: Pick<PgClient, "query">): Promise<CarriedOptOuts> {
  const suppression = await suppressionRows(db);
  const people: CarriedOptOuts["people"] = [];
  if (suppression.length > 0) {
    const byEmail = new Map(suppression.filter((s) => s.emailHash).map((s) => [s.emailHash!, s.reason]));
    const byDomain = new Map(suppression.filter((s) => !s.emailHash).map((s) => [s.domainHash, s.reason]));
    const hash = await bulkHasher(db);
    const r = await db.query<{ email: string }>("select distinct lower(btrim(email)) as email from people where email like '%@%'");
    for (const { email } of r.rows) {
      const domain = email.slice(email.lastIndexOf("@") + 1);
      const own = byEmail.get(await hash.email(email));
      const all = byDomain.get(await hash.domain(domain));
      if (own) people.push({ email, reason: own });
      if (all) people.push({ domain, reason: all });
    }
  }
  return { pepper: await readPepper(db), suppression, erasures: await erasuresOf(db), people };
}

/** Adds what was carried to the restored database; safe to run twice. */
export async function applyCarried(db: Db, c: CarriedOptOuts): Promise<void> {
  if (c.suppression.length === 0 && c.erasures.length === 0) return;
  await db.writeOnce(`keep.carry:${globalThis.crypto.randomUUID()}`, async (tx) => {
    if (c.pepper === (await readPepper(tx))) await insertKept(tx, c);
    const ws = await tx.query<{ id: string }>("select id from workspaces limit 1");
    if (!ws.rows[0]) return;
    for (const p of c.people) await suppressIn(tx, ws.rows[0].id, { email: p.email, domain: p.domain }, p.reason as SuppressionReason);
  });
}
