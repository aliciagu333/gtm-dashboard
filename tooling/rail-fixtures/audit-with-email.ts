// Rail fixture (BP-23, D564, DB-97): an audit writer that puts a person's email, name and a
// message body into the audit row. Audit rows are never rewritten (the chain hashes them), so a
// writer may hold only opaque ids and salted hashes. The audit check
// (tooling/checks/audit-pii.mjs) must report it.
import { auditAppend } from "@/lib/db/audit";
import type { PgClient } from "@/lib/db/client";

export async function logReply(tx: PgClient, ws: string, person: { email: string; name: string }, body: string) {
  await auditAppend(tx, {
    ws,
    actorKind: "job",
    action: "reply.captured",
    subject: person.email,
    detail: { name: person.name, body },
  });
}
