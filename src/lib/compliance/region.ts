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
