/**
 * The suppression screen's logic (BP-13, F-S4-06; contract rows SUPP.add, SUPP.import,
 * SUPP.export). Owner only (D118). Every change goes through the action wrapper (runAction) and
 * suppressIn, so an entry is a real suppression: hashed with the founder's pepper, never removed,
 * and the person's unsent steps and queued sends are cancelled at once (GC-D1, GC-D4, GC-D6).
 * With a Drive transport, each change is also appended to the add-only Drive file (DB-101).
 *
 * The list shows what the database can still name: suppression_global holds hashes only, so an
 * entry is shown with the person, address or domain this workspace knows for that hash (people,
 * accounts, and the domains the Owner typed on this screen). The do-not-contact list
 * (workspace_dnc, GC-C4) is shown beside the opt-out list and is never mixed into it.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import type { DriveTransport } from "../backup/drive";
import { appendDriveSuppression, readPepper, suppressionRows } from "../rights/keep-store";
import { normalizeDomain } from "../research/domain";
import { emailHash, domainHash, normalizeEmail } from "./hash";
import { suppressIn } from "./suppress";
import { previewImport, csvCell, type ImportPreview } from "./csv";

export { previewImport, type ImportPreview } from "./csv";

type Querier = Pick<PgClient, "query">;

export type EntryKind = "person" | "email" | "domain";
export interface ListEntry {
  list: "opt_out" | "do_not_contact";
  person: string | null;
  email: string | null;
  domain: string | null;
  reason: string;
}

export interface ListOptions {
  /** The add-only Drive suppression file (DB-101); a Drive failure never undoes the database row. */
  drive?: DriveTransport | null;
}

const EMAIL = /^[^\s@,;<>"'=+]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
const DOMAIN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ALREADY_MESSAGE = "Already on your do-not-contact list.";

async function syncDrive(db: Db, drive: DriveTransport | null | undefined): Promise<void> {
  if (!drive) return;
  try {
    await appendDriveSuppression(drive, await suppressionRows(db), await readPepper(db));
  } catch {
    // Drive unreachable: the database already holds the suppression; the next write or open catches up.
  }
}

function validateAdd(input: unknown): true | string {
  const i = input as { kind?: unknown; value?: unknown } | null;
  const value = typeof i?.value === "string" ? i.value.trim() : "";
  if (!value) return "Type a person, an email address or a domain.";
  if (i?.kind === "person") return UUID.test(value) ? true : "Pick a person from your list.";
  if (i?.kind === "email") return EMAIL.test(value) ? true : "That isn't an email address.";
  if (i?.kind === "domain") return DOMAIN.test(normalizeDomain(value) ?? value) ? true : "That isn't a domain (for example acme.com).";
  return "Choose person, email or domain.";
}

/** SUPP.add: "Add to do-not-contact" for a person, an email address or a whole domain. */
export async function addEntry(
  db: Db,
  ctx: ActionContext,
  input: { kind: EntryKind; value: string },
  opts: ListOptions = {},
): Promise<ActionResult<{ already: boolean; message?: string }>> {
  const r = await runAction<{ already: boolean; message?: string }>(db, ctx, {
    name: "suppression.list_add",
    idempotencyId: `suppression.list_add:${globalThis.crypto.randomUUID()}`,
    input,
    validate: validateAdd,
    run: async (tx) => {
      const value = input.value.trim();
      if (input.kind === "person") {
        const p = await tx.query<{ email: string | null }>("select email from people where id = $1 and workspace_id = $2", [value, ctx.ws]);
        const email = p.rows[0]?.email?.trim();
        if (!email) throw new NoEmail(p.rows.length ? "This person has no email address yet. Add their company's domain instead." : "That person isn't in this workspace.");
        const out = await suppressIn(tx, ctx.ws, { email }, "dnc_manual", { via: "list", kind: "person" });
        return out.added ? { already: false } : { already: true, message: ALREADY_MESSAGE };
      }
      if (input.kind === "email") {
        const out = await suppressIn(tx, ctx.ws, { email: normalizeEmail(value) }, "dnc_manual", { via: "list" });
        return out.added ? { already: false } : { already: true, message: ALREADY_MESSAGE };
      }
      const domain = normalizeDomain(value) ?? value.toLowerCase();
      // The domain the Owner typed is kept in the audit detail so the list can name it (a
      // company domain, never a person's address; addresses are stored as hashes only).
      const out = await suppressIn(tx, ctx.ws, { domain }, "dnc_manual", { via: "list", label: domain });
      return out.added ? { already: false } : { already: true, message: ALREADY_MESSAGE };
    },
  }).catch((e: unknown) => {
    if (e instanceof NoEmail) return { ok: false as const, code: "invalid" as const, message: e.message };
    throw e;
  });
  if (r.ok && r.data && !r.data.already) await syncDrive(db, opts.drive);
  return r;
}

class NoEmail extends Error {}

/** SUPP.import: adds the preview's accepted rows (re-checked here; formulas are never accepted). */
export async function confirmImport(db: Db, ctx: ActionContext, preview: ImportPreview, opts: ListOptions = {}): Promise<ActionResult<{ added: number }>> {
  // The preview came from the screen: check every value again, so nothing but a real address or
  // domain can be imported (SEC-14).
  const values = (preview?.accepted ?? []).map((a) => String(a?.value ?? ""));
  const checked = previewImport(["email", ...values].join("\n")).accepted;
  const r = await runAction<{ added: number }>(db, ctx, {
    name: "suppression.import",
    idempotencyId: `suppression.import:${globalThis.crypto.randomUUID()}`,
    input: { rows: checked.length },
    run: async (tx) => {
      let added = 0;
      for (const a of checked) {
        const target = a.kind === "email" ? { email: a.value } : { domain: a.value };
        const detail = a.kind === "domain" ? { via: "import", label: normalizeDomain(a.value) ?? a.value } : { via: "import" };
        if ((await suppressIn(tx, ctx.ws, target, "import", detail)).added) added++;
      }
      return { added };
    },
  });
  if (r.ok && r.data && r.data.added > 0) await syncDrive(db, opts.drive);
  return r;
}

/* ------------------------------------------------------------------ reading the list */

interface Known {
  emails: Map<string, { email: string; person: string | null }>;
  domains: Map<string, string>;
  people: Map<string, { name: string | null; email: string | null }>;
}

async function knownNames(db: Querier, ws: string): Promise<Known> {
  const emails = new Map<string, { email: string; person: string | null }>();
  const domains = new Map<string, string>();
  const people = new Map<string, { name: string | null; email: string | null }>();
  const domainSet = new Set<string>();

  const ppl = await db.query<{ id: string; name: string | null; email: string | null; ws: string }>(
    "select id, name, lower(btrim(email)) as email, workspace_id as ws from people order by (workspace_id = $1) desc, created_at",
    [ws],
  );
  for (const p of ppl.rows) {
    if (p.ws === ws) people.set(p.id, { name: p.name, email: p.email });
    if (!p.email) continue;
    const h = await emailHash(db, p.email);
    // This workspace's name wins over another workspace's for the same address.
    if (!emails.has(h)) emails.set(h, { email: p.email, person: p.ws === ws ? p.name : null });
    const at = p.email.lastIndexOf("@");
    if (at > 0) domainSet.add(p.email.slice(at + 1));
  }
  const acc = await db.query<{ d: string | null }>("select distinct domain_norm as d from accounts where domain_norm is not null");
  for (const a of acc.rows) if (a.d) domainSet.add(a.d);
  const typed = await db.query<{ d: string | null }>(
    "select distinct detail ->> 'label' as d from audit_log where action = 'suppression.add' and detail ? 'label'",
  );
  for (const t of typed.rows) if (t.d) domainSet.add(t.d);
  for (const d of domainSet) {
    const norm = normalizeDomain(d) ?? d.trim().toLowerCase();
    const h = await domainHash(db, norm);
    if (!domains.has(h)) domains.set(h, norm);
  }
  return { emails, domains, people };
}

/** Both lists for the suppression screen: opt-outs (every workspace, GC-D1) and this workspace's do-not-contact list. */
export async function listEntries(db: Querier, ws: string): Promise<ListEntry[]> {
  const known = await knownNames(db, ws);
  const out: ListEntry[] = [];
  const rows = await db.query<{ e: string | null; d: string; reason: string }>(
    "select email_hash as e, domain_hash as d, reason from suppression_global order by first_seen_at desc, id",
  );
  for (const r of rows.rows) {
    if (r.e) {
      const k = known.emails.get(r.e);
      out.push({ list: "opt_out", person: k?.person ?? null, email: k?.email ?? null, domain: known.domains.get(r.d) ?? null, reason: r.reason });
    } else {
      out.push({ list: "opt_out", person: null, email: null, domain: known.domains.get(r.d) ?? null, reason: r.reason });
    }
  }
  const dnc = await db.query<{ kind: string; h: string; reason: string | null; person_id: string | null }>(
    "select kind, value_hash as h, reason, person_id from workspace_dnc where workspace_id = $1 order by created_at desc, id",
    [ws],
  );
  for (const r of dnc.rows) {
    const p = r.person_id ? known.people.get(r.person_id) : undefined;
    const byHash = r.kind === "email" ? known.emails.get(r.h) : undefined;
    const email = p?.email ?? byHash?.email ?? null;
    const at = email ? email.lastIndexOf("@") : -1;
    out.push({
      list: "do_not_contact",
      person: p?.name ?? byHash?.person ?? null,
      email,
      domain: r.kind === "domain" ? (known.domains.get(r.h) ?? null) : at > 0 ? email!.slice(at + 1) : null,
      reason: r.reason ?? "dnc_manual",
    });
  }
  return out;
}

/** SUPP.export: both lists as a CSV a spreadsheet shows as text (= + - @ cells neutralized, SEC-14); one audit row. */
export async function exportCsv(db: Db, ctx: ActionContext): Promise<ActionResult<string>> {
  return runAction<string>(db, ctx, {
    name: "suppression.export",
    idempotencyId: `suppression.export:${globalThis.crypto.randomUUID()}`,
    run: async (tx) => {
      const rows = await listEntries(tx, ctx.ws);
      const lines = ["list,person,email,domain,reason"];
      for (const r of rows) lines.push([r.list, r.person, r.email, r.domain, r.reason].map(csvCell).join(","));
      return lines.join("\r\n");
    },
  });
}
