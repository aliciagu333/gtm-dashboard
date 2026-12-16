/**
 * Recipient region rules (GC-F3, F-S4-09, D108). Region comes only from a sourced fact (an ISO
 * country code on a cited source) or from the Owner's answer to "Where is {name}?". It is never
 * guessed: not by the AI, not from a time zone, a UTC offset or a zone abbreviation (UI-69).
 *
 * Rule table: US passes with no notice; EU (every member state alike) and UK get the notice and
 * no pixel; a UK sole trader needs consent; Canada needs CASL proof (a sourced claim id); Other
 * gets the strictest rules; unknown blocks and asks the Owner. Pixels are never used.
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";

export type Region = "us" | "eu" | "uk" | "ca" | "other" | "unknown";
export type KnownRegion = Exclude<Region, "unknown">;

/** The Owner's five choices, in the order the question shows them. */
export const REGION_OPTIONS: ReadonlyArray<{ value: KnownRegion; label: string }> = [
  { value: "us", label: "US" },
  { value: "uk", label: "UK" },
  { value: "eu", label: "EU" },
  { value: "ca", label: "Canada" },
  { value: "other", label: "Other" },
];

const KNOWN = new Set<string>(REGION_OPTIONS.map((o) => o.value));

/** The 27 EU member states (ISO 3166-1 alpha-2). Every one is treated the same (D108). */
const EU_MEMBERS = new Set([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE",
  "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
]);

/**
 * Region for an ISO 3166-1 alpha-2 country code from a sourced fact. Anything that is not a
 * two-letter code (a time zone, an offset, "PST", "Europe/Lisbon", empty) is "unknown".
 */
export function regionForCountry(code: string | null | undefined): Region {
  const c = (code ?? "").trim();
  if (!/^[A-Za-z]{2}$/.test(c)) return "unknown";
  const u = c.toUpperCase();
  if (u === "US") return "us";
  if (u === "GB") return "uk";
  if (u === "CA") return "ca";
  if (EU_MEMBERS.has(u)) return "eu";
  return "other";
}

/** The question the Owner sees when a recipient's region is unknown. */
export function regionQuestion(name: string): string {
  return `Where is ${name.trim()}?`;
}

/** The notice kind a region needs in the email: EU and UK theirs, Other and unknown the strictest (EU). */
export function noticeFor(region: Region): "eu" | "uk" | null {
  if (region === "uk") return "uk";
  if (region === "eu" || region === "other" || region === "unknown") return "eu";
  return null;
}

const NOTICES: Record<"eu" | "uk", string> = {
  eu: "Why you got this: I found your work email on a public source (your company's website or a public listing). Reply and I will delete your details.",
  uk: "Why you got this: I found your work email on a public source (your company's website or a public listing). Reply and I will delete your details.",
};

/** The notice text added to an email for a recipient in this region, or null for none. */
export function regionNotice(region: Region): string | null {
  const kind = noticeFor(region);
  return kind ? NOTICES[kind] : null;
}

/** REGION.ask: the Owner's answer to "Where is {name}?" (never "unknown", never made up). */
export async function setRegionForPerson(
  db: Db,
  ctx: ActionContext,
  a: { personId: string; region: KnownRegion; idempotencyId: string },
): Promise<ActionResult<{ region: KnownRegion }>> {
  return runAction(db, ctx, {
    name: "region.set",
    idempotencyId: a.idempotencyId,
    subject: a.personId,
    input: a,
    validate: (i) => (KNOWN.has(String((i as typeof a).region)) ? true : "Pick one: US, UK, EU, Canada or Other."),
    run: async (tx) => {
      const r = await tx.query("update people set region = $3, region_source = 'owner' where id = $1 and workspace_id = $2 returning id", [
        a.personId,
        ctx.ws,
        a.region,
      ]);
      if (r.rows.length === 0) throw new RegionRefusal("We couldn't find that person.");
      return { region: a.region };
    },
  }).catch(refusalResult);
}

/** Records the sourced claim that is a Canadian recipient's CASL proof (published address for business contact). */
export async function recordCaslProof(
  db: Db,
  ctx: ActionContext,
  a: { personId: string; claimId: string; idempotencyId: string },
): Promise<ActionResult<{ claimId: string }>> {
  return runAction(db, ctx, {
    name: "region.casl_proof",
    idempotencyId: a.idempotencyId,
    subject: a.personId,
    input: a,
    validate: (i) => (typeof (i as typeof a).claimId === "string" && (i as typeof a).claimId.length > 0 ? true : "Pick the source that shows they published this address."),
    run: async (tx) => {
      const c = await tx.query("select id from evidence_claims where id = $1 and workspace_id = $2", [a.claimId, ctx.ws]);
      if (c.rows.length === 0) throw new RegionRefusal("We couldn't find that source. Pick a saved source.");
      const r = await tx.query("update people set casl_proof_claim_id = $3 where id = $1 and workspace_id = $2 returning id", [a.personId, ctx.ws, a.claimId]);
      if (r.rows.length === 0) throw new RegionRefusal("We couldn't find that person.");
      return { claimId: a.claimId };
    },
  }).catch(refusalResult);
}

class RegionRefusal extends Error {}

function refusalResult(e: unknown): { ok: false; code: "invalid"; message: string } {
  if (e instanceof RegionRefusal) return { ok: false, code: "invalid", message: e.message };
  throw e;
}

// ---- PERSON.region.set: the one region gate (BP-06 field, BP-11 rules, BP-26 bulk) ------------
const ALL_REGIONS = new Set<string>(["us", "eu", "uk", "ca", "other", "unknown"]);
export const REGION_SET_MESSAGES = {
  person: "We couldn't find that person.",
  region: "Pick US, UK, EU, Canada or Other.",
  forbidden: "You don't have permission to do that.",
} as const;

/** True when moving from `from` to `to` adds (or changes) the notice an email must carry (GC-A2). */
export function addsNotice(from: string | null, to: Region): boolean {
  const next = noticeFor(to);
  const prev = noticeFor((ALL_REGIONS.has(String(from)) ? from : "unknown") as Region);
  return next !== null && prev !== next;
}

/**
 * GC-A2 for a region change: a change that adds a required notice blocks the person's approved
 * unsent steps until the Owner approves the new sequence version (the live approval is voided and
 * the version raised, as a body edit would).
 */
async function blockApprovedForNotice(tx: Pick<import("../db/client").PgClient, "query">, ws: string, personId: string): Promise<number> {
  const seqs = await tx.query<{ sequence_id: string }>(
    `select distinct sequence_id from sequence_steps
      where person_id = $1 and workspace_id = $2 and status in ('approved','scheduled','preflight','to_paste')`,
    [personId, ws],
  );
  for (const { sequence_id } of seqs.rows) {
    await tx.query("update sequences set version = version + 1 where id = $1", [sequence_id]);
    await tx.query("update approvals set undone_at = now(), void_reason = 'region: a required notice was added' where subject_type = 'sequence' and subject_id = $1 and undone_at is null", [sequence_id]);
    await tx.query(
      "update sequence_steps set status = 'blocked' where sequence_id = $1 and person_id = $2 and status in ('approved','scheduled','preflight','to_paste')",
      [sequence_id, personId],
    );
    await tx.query("update sequences set status = 'ready' where id = $1 and status = 'approved'", [sequence_id]);
  }
  return seqs.rows.length;
}

/**
 * PERSON.region.set (US / UK / EU / Canada / Other, or back to unknown): the single region edit and
 * the only code path that changes a person's region. The bulk "Set region" calls this same function
 * with `personIds` (one transaction, an audit row per person), never a second path.
 */
export async function setPersonRegion(
  db: Db,
  ctx: ActionContext,
  input: { personId?: string; personIds?: string[]; region: string; idempotencyId: string },
): Promise<ActionResult<{ region: Region; blockedSequences: number; updated: string[] }>> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: REGION_SET_MESSAGES.forbidden };
  if (!ALL_REGIONS.has(String(input?.region))) return { ok: false, code: "invalid", message: REGION_SET_MESSAGES.region };
  const ids = input.personIds ? [...new Set(input.personIds.map(String))] : [String(input.personId ?? "")];
  const many = !!input.personIds;
  const region = input.region as Region;
  if (!many) {
    const p = await db.query<{ id: string }>("select id from people where id::text = $1 and workspace_id = $2", [ids[0], ctx.ws]);
    if (!p.rows[0]) return { ok: false, code: "invalid", message: REGION_SET_MESSAGES.person };
  }
  return runAction(db, ctx, {
    name: "person.region.set",
    idempotencyId: input.idempotencyId,
    input,
    subject: many ? undefined : ids[0],
    run: async (tx) => {
      let blockedSequences = 0;
      const updated: string[] = [];
      for (const id of ids) {
        const cur = await tx.query<{ id: string; region: string | null }>("select id, region from people where id::text = $1 and workspace_id = $2 for update", [id, ctx.ws]);
        const person = cur.rows[0];
        if (!person) continue;
        const from = person.region ?? "unknown";
        await tx.query("update people set region = $2, region_source = case when $2 = 'unknown' then region_source else 'owner' end where id = $1", [person.id, region]);
        if (from !== region && addsNotice(from, region)) blockedSequences += await blockApprovedForNotice(tx, ctx.ws, person.id);
        // A bulk edit keeps one audit row per person, like the same number of single edits.
        if (many) await tx.query("select audit_append($1, $2, $3, $4, $5, $6::jsonb)", [ctx.ws, "user", ctx.actorId ?? null, "person.region.set", person.id, JSON.stringify({ region })]);
        updated.push(person.id);
      }
      return { region, blockedSequences, updated };
    },
  });
}
