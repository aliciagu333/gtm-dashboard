/**
 * BP-23 e2e fixture (window.__GTM_E2E__.rights = "seeded", never in production): the workspace
 * "Lane Demo" with one person, Mirela Okonkwo-Vance, an opted-out address and two backup
 * versions in the fake Drive. Raw state setup only.
 */
import type { Db } from "../db/open";
import type { DriveTransport } from "../backup/drive";
import { emailHash, domainHash } from "../suppression/hash";

export const E2E_PERSON = { name: "Mirela Okonkwo-Vance", email: "mirela.ov@quillmere.example.com", domain: "quillmere.example.com" };
const OPTED_OUT = "former.lead@quillmere.example.com";

export async function seedRightsForE2E(db: Db, ws: string, drive: DriveTransport): Promise<void> {
  const seeded = await db.query<{ n: number }>("select count(*)::int as n from people where email = $1", [E2E_PERSON.email]);
  if (Number(seeded.rows[0].n) > 0) return;
  await db.query("update workspaces set name = 'Lane Demo' where id = $1", [ws]);
  const acc = (
    await db.query<{ id: string }>(
      "insert into accounts (workspace_id, domain_norm, name) values ($1, $2, 'Quillmere') on conflict do nothing returning id",
      [ws, E2E_PERSON.domain],
    )
  ).rows[0]?.id ?? (await db.query<{ id: string }>("select id from accounts where workspace_id = $1 and domain_norm = $2", [ws, E2E_PERSON.domain])).rows[0].id;
  const person = (
    await db.query<{ id: string }>("insert into people (workspace_id, account_id, name, email, title) values ($1, $2, $3, $4, 'VP Customer Success') returning id", [
      ws,
      acc,
      E2E_PERSON.name,
      E2E_PERSON.email,
    ])
  ).rows[0].id;
  await db.query(
    "insert into suppression_global (email_hash, domain_hash, reason) values ($1, $2, 'unsubscribe_link') on conflict do nothing",
    [await emailHash(db, OPTED_OUT), await domainHash(db, E2E_PERSON.domain)],
  );
  // The local run log lists the person (erasure deletes the entry).
  await db.query("insert into agent_runs (workspace_id, job_type, trace_id, model, prompt_version, person_ids, request_id, status) values ($1, 'writer', 't-e2e', 'm', 'p', $2::jsonb, 'r-e2e', 'ok')", [
    ws,
    JSON.stringify([person]),
  ]);
  for (const name of ["backup-000001.enc", "backup-000002.enc"]) {
    await drive({ op: "files.create", name, parents: ["appDataFolder"], bytes: new TextEncoder().encode(`backup mentioning ${E2E_PERSON.name}`) });
  }
}
