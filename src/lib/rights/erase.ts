/**
 * Per-person erasure inside one transaction (DATA_MODEL §8 "Per-person erasure", D564).
 * Deletes the person, the claims about them, their message bodies and steps, their replies and
 * reply bodies, the meeting-kit mentions and the run-log entries that list them; nulls person_id
 * in sends and events (events only through BP-06's transaction-local erase flag). Audit rows are
 * never touched: they hold opaque ids only, so the deleted id becomes unlinkable.
 *
 * Tables are created by many prompts; a statement runs only when its table and columns exist, so
 * a database at any schema version is erased as far as it holds the person.
 */
import type { PgClient } from "../db/client";
import { emailHash } from "../suppression/hash";

type Q = Pick<PgClient, "query">;

export async function columnsOf(tx: Q): Promise<Map<string, Set<string>>> {
  const r = await tx.query<{ t: string; c: string }>(
    "select table_name as t, column_name as c from information_schema.columns where table_schema = 'public'",
  );
  const m = new Map<string, Set<string>>();
  for (const { t, c } of r.rows) {
    if (!m.has(t)) m.set(t, new Set());
    m.get(t)!.add(c);
  }
  return m;
}

/** The hashed identifier kept for an erased person: their email's hash, else a hash of their id. */
export async function personIdentifierHash(tx: Q, p: { id: string; email: string | null }): Promise<string> {
  return p.email?.trim() ? emailHash(tx, p.email) : emailHash(tx, `person:${p.id}`);
}

export interface PersonRow {
  id: string;
  workspace_id: string;
  email: string | null;
  name: string | null;
}

export async function findPerson(tx: Q, personId: string): Promise<PersonRow | null> {
  const r = await tx.query<PersonRow>("select id, workspace_id, email, name from people where id = $1", [personId]);
  return r.rows[0] ?? null;
}

/** People whose identifier hash is in `hashes` (used by the replay after a restore). */
export async function peopleByIdentifierHash(tx: Q, hashes: Set<string>): Promise<PersonRow[]> {
  if (hashes.size === 0) return [];
  const all = await tx.query<PersonRow>("select id, workspace_id, email, name from people");
  const hit: PersonRow[] = [];
  for (const p of all.rows) if (hashes.has(await personIdentifierHash(tx, p))) hit.push(p);
  return hit;
}

/** Erases one person's rows. Returns how many statements changed something. */
export async function erasePersonRows(tx: Q, person: PersonRow, out?: { fileKeys: string[] }): Promise<number> {
  const cols = await columnsOf(tx);
  const has = (t: string, ...c: string[]) => cols.has(t) && c.every((x) => cols.get(t)!.has(x));
  const id = person.id;
  const name = person.name?.trim() ?? "";
  let changed = 0;
  const run = async (sql: string, params: unknown[]) => {
    const r = await tx.query(sql, params);
    if ((r as { affectedRows?: number }).affectedRows) changed++;
  };

  // BP-30 (D631, D632): recordings, consents and rehearsals of their meetings. The private files
  // are named in `out` for the caller to delete after the commit; any left behind are swept.
  if (has("meeting_recordings", "file_key") && has("meetings", "person_id", "people")) {
    // Their meetings: named as the person or an attendee, or at their account with no one named.
    const mine = `select id from meetings where person_id = $1 or $1::uuid = any(people)
      or (person_id is null and cardinality(people) = 0 and account_id = (select account_id from people where id = $1))`;
    const keys = await tx.query<{ k: string }>(`select file_key as k from meeting_recordings where meeting_id in (${mine})`, [id]);
    out?.fileKeys.push(...keys.rows.map((r) => r.k));
    await run(`delete from meeting_recordings where meeting_id in (${mine})`, [id]);
    await run(`delete from call_consents where meeting_id in (${mine})`, [id]);
    if (has("rehearsal_sessions", "meeting_id")) await run(`delete from rehearsal_sessions where meeting_id in (${mine})`, [id]);
  }

  // Claims and evidence that name the person (claims carry the domain as subject, so match by name).
  if (name && has("evidence_claims", "claim_text", "quote")) {
    await run("delete from evidence_claims where claim_text ilike $1 or quote ilike $1", [`%${name}%`]);
  }
  // BP-25 (D580): champion moves and founder-imported rows (sources with provenance founder_input)
  // are personal data. Moves go first: they reference the founder row they were found in.
  // They go before the snapshot masking below, which would hide the name and email they match on.
  const email = person.email?.trim().toLowerCase() ?? "";
  if (has("champion_moves", "person_name", "person_email_hash")) {
    const hash = email ? await emailHash(tx, email) : null;
    await run(
      `delete from champion_moves where workspace_id = $1
         and (($2 <> '' and lower(btrim(person_name)) = lower($2)) or ($3::text is not null and person_email_hash = $3))`,
      [person.workspace_id, name, hash],
    );
  }
  // A name shorter than 3 characters is too common to match on (it would take other people's rows).
  const rowName = name.length >= 3 ? name : "";
  if (has("sources", "provenance", "snapshot_text") && (rowName || email)) {
    const founderRows = `select id from sources where workspace_id = $1 and provenance = 'founder_input'
         and (($2 <> '' and position(lower($2) in lower(snapshot_text)) > 0)
           or ($3 <> '' and position($3 in lower(snapshot_text)) > 0))`;
    // Claims cite their source with on-delete-restrict: the claims on these rows go first.
    if (has("evidence_claims", "source_id")) {
      await run(`delete from evidence_claims where workspace_id = $1 and source_id in (${founderRows})`, [person.workspace_id, rowName, email]);
    }
    await run(`delete from sources where id in (${founderRows})`, [person.workspace_id, rowName, email]);
  }
  // Stored public-page snapshots that name them (D569): masked in place, same length, so other
  // claims' quote offsets still hold; only under the erase flag (the WEB-32 freeze allows nothing else).
  if (has("sources", "snapshot_text", "workspace_id")) {
    // Longest first, so an email that contains the name is masked whole.
    const needles = [name, person.email?.trim() ?? ""].filter((x) => x.length >= 3).sort((a, b) => b.length - a.length);
    if (needles.length) {
      await tx.query("select set_config('gtm.erase_person', 'on', true)");
      for (const n of needles) {
        const pattern = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        await run(
          "update sources set snapshot_text = regexp_replace(snapshot_text, $2, repeat('*', char_length($3)), 'gi') where workspace_id = $1 and snapshot_text ilike $4",
          [person.workspace_id, pattern, n, `%${n.replace(/[\\%_]/g, "\\$&")}%`],
        );
      }
      await tx.query("select set_config('gtm.erase_person', 'off', true)");
    }
  }
  // Meeting kits for meetings they attended; then drop them from the attendee list.
  if (has("meetings", "people") && has("meeting_kits", "meeting_id")) {
    await run(
      "delete from meeting_kits where meeting_id in (select id from meetings where $1::uuid = any(people))",
      [id],
    );
  }
  if (has("meetings", "people")) {
    await run(
      // meetings.people is uuid[] (BP-16); the attendee leaves the list, the meeting stays.
      "update meetings set people = array_remove(people, $1::uuid) where $1::uuid = any(people)",
      [id],
    );
  }
  // Replies and their bodies.
  if (has("replies", "person_id")) {
    if (has("reply_bodies", "reply_id")) await run("delete from reply_bodies where reply_id in (select id from replies where person_id = $1)", [id]);
    await run("delete from replies where person_id = $1", [id]);
  }
  // Sends keep their counts, not the person.
  if (has("sends", "person_id")) await run("update sends set person_id = null where person_id = $1", [id]);
  // Steps and their bodies.
  if (has("sequence_steps", "person_id")) {
    if (has("sends", "step_id")) await run("update sends set step_id = null where step_id in (select id from sequence_steps where person_id = $1)", [id]);
    if (has("message_bodies", "step_id")) await run("delete from message_bodies where step_id in (select id from sequence_steps where person_id = $1)", [id]);
    await run("delete from sequence_steps where person_id = $1", [id]);
  }
  // Run log entries that list them.
  if (has("agent_runs", "person_ids")) await run("delete from agent_runs where person_ids @> jsonb_build_array($1::text)", [id]);
  // Other per-person rows.
  for (const t of ["opt_out_events", "unsubscribe_tokens", "tasks"]) {
    if (has(t, "person_id")) await run(`delete from ${t} where person_id = $1`, [id]);
  }
  // Events: only person_id may change, and only under the erase flag (BP-06 trigger).
  if (has("events", "person_id")) {
    await tx.query("select set_config('gtm.erase_person', 'on', true)");
    await run("update events set person_id = null where person_id = $1", [id]);
    await tx.query("select set_config('gtm.erase_person', 'off', true)");
  }
  await run("delete from people where id = $1", [id]);
  return changed;
}
