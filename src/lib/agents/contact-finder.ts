/**
 * Agent 6, the contact finder (non-LinkedIn) (AGENTS §3 agent 6, F-S2-05, BP-06).
 *
 * runContactFinder(db, deps, { ws, accountId, nowMs }) ->
 *   { contacts: { personId, name, roleTag, fn, roleReason, cardIds, emailStatus }[],
 *     buyingGroup: { rolesFound, rolesMissing }, disqualifier: string | null, stopReason: string | null }
 * findAnotherContact(db, ctx, deps, { accountId, nowMs, idempotencyId }) (PERSON.find_more) ->
 *   { ok: true, personId: string | null, message } | { ok: false, message }
 * deps = { research (CT-1 client), sources (SourceReader), qx (Quarantine), mapRoles, verifier }
 *
 * Steps: refuse a suppressed domain first (GC-D3); search a few fixed queries and fetch each hit
 * through the research client (LinkedIn is refused there and skipped here too); read each page
 * only through QX; store every people fact (person_name, person_title, person_email, D161) as an
 * evidence card. Candidates for the model are this run's people cards whose source is at most
 * 183 days old. mapRoles (a Small model) gets { stage, roles, candidates } and returns
 * { contacts: { name, title, role_tag, function, role_reason, card_ids, email? }[] }.
 * Code checks every contact (never trusts the model):
 *  - role_tag is one of the stage's roles (pre-seed problem_owner + daily_user; seed champion +
 *    economic_buyer; Series A+ 3–5 across >= 2 functions); 1–3 contacts, 5 at Series A+;
 *  - every kept card is a candidate of this run (so this account's, non-LinkedIn, <= 6 months),
 *    and its quote names the person, this company and the title, with no "former" wording
 *    (AI-43); a contact with no such card is dropped. The card ids go in people.source_claim_ids;
 *  - an email is stored only when the verifier says valid (F-S2-09); otherwise the person is
 *    kept with no address and status unverified (or invalid). A guessed email never enters.
 * People go in through BP-05a's addPerson (action wrapper, audit). A same-name person already on
 * this account is reused, never duplicated; a same name at another company is another person.
 * Nobody reachable -> accounts.disqualifier "no reachable person" (re-tiered).
 */
import { z } from "zod";
import type { Db } from "../db/open";
import type { ActionContext } from "../db/action";
import type { CompanyStage } from "../contracts/stage-config";
import type { ResearchClient, SourceReader } from "../contracts/research";
import type { Quarantine } from "../contracts/qx";
import { readCurrentStage } from "../stage/config";
import { isSuppressedTarget } from "../suppression/check";
import { isBlockedUrl } from "../research/denylist";
import { storeClaim } from "../research/store";
import { addPerson } from "../research/accounts";
import { retierWith } from "../research/tiers";
import { CARD_MAX_AGE_DAYS, CARD_DAY_MS, loggedCall } from "./bp06-cards";
import { hasUrlOrMarkup } from "../compliance/qx-validate";

z.config({ jitless: true });

export const NO_REACHABLE_PERSON = "no reachable person";

export const STAGE_ROLES: Record<CompanyStage, readonly string[]> = {
  pre_seed: ["problem_owner", "daily_user"],
  seed: ["champion", "economic_buyer"],
  series_a_plus: ["champion", "economic_buyer", "user_lead", "technical_evaluator", "executive_sponsor"],
};
const MAX_CONTACTS: Record<CompanyStage, number> = { pre_seed: 3, seed: 3, series_a_plus: 5 };
const ALL_ROLES = [...new Set(Object.values(STAGE_ROLES).flat())];
const PEOPLE_FIELDS = new Set(["person_name", "person_title", "person_email"]);
const MAX_SEARCHES = 3;
const MAX_FETCHES = 8;

export const CONTACT_MESSAGES = {
  found: (name: string) => `Found ${name}.`,
  none: "No one else found, with sources checked",
  cap: "Stopped: the research budget or daily cost limit ran out. Try again later.",
  suppressed: "Not searched: this company is on your do-not-contact list (opted out).",
  missing: "That company isn't in your list.",
  noStage: "Pick your stage first.",
  output: "The contact finder's answer couldn't be used.",
} as const;

/** The verification adapter's check (src/lib/verify/email, createEmailVerifier). */
export interface EmailChecker {
  check(db: Db, ws: string, email: string): Promise<{ status: "valid" | "unverified" | "invalid"; via?: string | null; reason?: string | null }>;
}
export interface Candidate {
  cardId: string;
  quote: string;
  url: string;
  publishedAt: string | null;
}
export interface MapRolesInput {
  stage: CompanyStage;
  roles: string[];
  candidates: Candidate[];
}
export interface ContactFinderDeps {
  research: ResearchClient;
  sources: SourceReader;
  qx: Quarantine;
  /** Raw model JSON: { contacts: [...] } (validated here). */
  mapRoles(input: MapRolesInput): Promise<unknown>;
  verifier: EmailChecker;
}
export interface FoundContact {
  personId: string;
  name: string;
  roleTag: string;
  fn: string;
  roleReason: string;
  cardIds: string[];
  emailStatus: "valid" | "unverified" | "invalid" | "founder_confirmed";
}
export interface ContactFinderResult {
  contacts: FoundContact[];
  buyingGroup: { rolesFound: string[]; rolesMissing: string[] };
  disqualifier: string | null;
  stopReason: string | null;
}

const short = (max: number) => z.string().trim().min(1).max(max).refine((s) => !hasUrlOrMarkup(s));
const MapOut = z.strictObject({
  contacts: z
    .array(
      z.strictObject({
        name: short(300),
        title: short(200),
        role_tag: z.string().trim().max(40),
        function: short(60),
        role_reason: short(300),
        card_ids: z.array(z.string().max(64)).max(10),
        email: z.string().trim().max(320).nullable().optional(),
      }),
    )
    .max(20),
});
type MappedContact = z.infer<typeof MapOut>["contacts"][number];

const FORMER = /\b(former|formerly|ex-|previously|left|retired|departed)\b/i;
const norm = (s: string) => s.normalize("NFKC").replace(/[​-‏‪-‮⁦-⁩﻿]/g, "").toLowerCase();

class Stop extends Error {}

interface Gathered {
  stage: CompanyStage;
  domain: string;
  company: string;
  candidates: Candidate[];
}

/** Search, fetch, QX and store people cards for one account (no people written here). */
async function gather(db: Db, deps: ContactFinderDeps, ws: string, accountId: string, nowMs: number): Promise<Gathered | { stop: string }> {
  const acct = await db.query<{ domain_norm: string; name: string }>("select domain_norm, name from accounts where id::text = $1 and workspace_id = $2", [accountId, ws]);
  const a = acct.rows[0];
  if (!a) return { stop: CONTACT_MESSAGES.missing };
  if (await isSuppressedTarget(db, { domain: a.domain_norm })) return { stop: CONTACT_MESSAGES.suppressed };
  const stage = await readCurrentStage(db, ws);
  if (!stage) return { stop: CONTACT_MESSAGES.noStage };

  const queries = [`${a.domain_norm} team`, `${a.name} leadership team`, `${a.name} head of finance operations`].slice(0, MAX_SEARCHES);
  const fetched = new Set<string>();
  const candidates: Candidate[] = [];
  const oldest = nowMs - CARD_MAX_AGE_DAYS * CARD_DAY_MS;
  try {
    for (const q of queries) {
      const r = await deps.research.search(q);
      if (r.status === "refused") {
        if (r.reason === "cost_cap" || r.reason === "spend_paused") throw new Stop();
        continue;
      }
      if (r.status !== "ok") continue;
      for (const hit of r.results) {
        if (fetched.has(hit.url) || fetched.size >= MAX_FETCHES || isBlockedUrl(hit.url)) continue;
        fetched.add(hit.url);
        const f = await deps.research.fetch(hit.url);
        if (f.status === "refused") {
          if (f.reason === "cost_cap" || f.reason === "spend_paused") throw new Stop();
          continue;
        }
        if (f.outcome !== "ok") continue;
        const view = await deps.sources.get(f.sourceId);
        if (!view || view.snapshotText === null) continue;
        const qx = await deps.qx.extract({ kind: "web_page", text: view.snapshotText, mediaType: "text/plain", url: view.url });
        if (!qx.ok || qx.output.injection_suspected) continue;
        const published = qx.output.published_at;
        const dated = published ? Date.parse(published) : Date.parse(view.fetchedAt);
        const fresh = Number.isFinite(dated) && dated >= oldest;
        for (const fact of qx.output.facts) {
          if (!PEOPLE_FIELDS.has(fact.field)) continue;
          const stored = await storeClaim(db, {
            ws,
            url: view.url,
            subject: a.domain_norm,
            claimText: `${fact.field}: ${fact.value}`.slice(0, 500),
            quote: fact.quote,
            statedOrInferred: "stated",
            field: fact.field,
          });
          if (stored.ok && stored.verified && fresh) candidates.push({ cardId: stored.claimId, quote: fact.quote, url: view.url, publishedAt: published });
        }
      }
    }
  } catch (e) {
    if (e instanceof Stop) return { stop: CONTACT_MESSAGES.cap };
    throw e;
  }
  return { stage, domain: a.domain_norm, company: a.name, candidates };
}

/** AI-43: the card's quote ties this person, this company and a current role. */
function ties(quote: string, c: MappedContact, g: Gathered): boolean {
  const q = norm(quote);
  if (FORMER.test(q)) return false;
  if (!q.includes(norm(c.name))) return false;
  if (!q.includes(norm(g.company)) && !q.includes(norm(g.domain))) return false;
  return q.includes(norm(c.title));
}

interface Checked {
  c: MappedContact;
  roleTag: string;
  cardIds: string[];
}

/** Validates the model's contacts against the candidates and the allowed roles. */
function checkContacts(raw: unknown, g: Gathered, allowed: readonly string[]): Checked[] | null {
  const parsed = MapOut.safeParse(raw);
  if (!parsed.success) return null;
  const byId = new Map(g.candidates.map((x) => [x.cardId, x]));
  const out: Checked[] = [];
  const seen = new Set<string>();
  for (const c of parsed.data.contacts) {
    const roleTag = c.role_tag.toLowerCase();
    if (!allowed.includes(roleTag)) continue;
    const key = norm(c.name);
    if (seen.has(key)) continue;
    const cardIds = c.card_ids.filter((id) => {
      const card = byId.get(id);
      return card !== undefined && ties(card.quote, c, g);
    });
    if (cardIds.length === 0) continue;
    seen.add(key);
    out.push({ c, roleTag, cardIds: [...new Set(cardIds)] });
  }
  return out;
}

/** Audited as the agent, not the founder (addPerson is Owner-only, so the role stays owner). */
const agentCtx = (ws: string): ActionContext => ({ role: "owner", ws, actorId: "agent:contact_finder" });

/** Stores one checked contact; returns null when it can't be tied to this account. */
async function storeContact(
  db: Db,
  deps: ContactFinderDeps,
  ctx: ActionContext,
  accountId: string,
  k: Checked,
  idempotencyId: string,
): Promise<FoundContact | null> {
  const { c } = k;
  const existing = await db.query<{ id: string; email_status: FoundContact["emailStatus"]; source_claim_ids: string[] }>(
    "select id, email_status, source_claim_ids from people where account_id = $1 and workspace_id = $2 and lower(btrim(name)) = lower(btrim($3)) order by created_at limit 1",
    [accountId, ctx.ws, c.name],
  );
  const fn = c.function.toLowerCase();
  if (existing.rows[0]) {
    const p = existing.rows[0];
    const ids = [...new Set([...(p.source_claim_ids ?? []), ...k.cardIds])];
    await db.writeInfra(`contact.refresh:${p.id}:${crypto.randomUUID()}`, async (tx) => {
      await tx.query("update people set source_claim_ids = $2::uuid[], role_reason = coalesce(nullif(btrim(role_reason), ''), $3), role_tag = coalesce(role_tag, $4) where id = $1", [
        p.id,
        ids,
        c.role_reason,
        k.roleTag,
      ]);
    });
    return { personId: p.id, name: c.name, roleTag: k.roleTag, fn, roleReason: c.role_reason, cardIds: k.cardIds, emailStatus: p.email_status };
  }

  // F-S2-09: an address is kept only when the verifier says valid; a guess never enters.
  let email: string | null = null;
  let status: FoundContact["emailStatus"] = "unverified";
  let via: string | null = null;
  // AI-43: an address another company's person already holds is not this person's address,
  // so it is dropped (the person is still added, unverified), never merged across companies.
  const heldElsewhere = c.email
    ? (
        await db.query("select 1 from people where workspace_id = $1 and email = lower(btrim($2)) and account_id <> $3 limit 1", [ctx.ws, c.email, accountId])
      ).rows.length > 0
    : false;
  if (c.email && !heldElsewhere) {
    const v = await deps.verifier.check(db, ctx.ws, c.email);
    status = v.status;
    if (v.status === "valid") {
      email = c.email;
      via = v.via ?? "published_source";
    }
  }
  const added = await addPerson(db, ctx, { accountId, name: c.name, title: c.title, email, idempotencyId });
  if (!added.ok || !added.data) return null;
  const personId = added.data.personId;
  // AI-43: an address already held by a person at another company is never re-attributed.
  const owner = await db.query<{ account_id: string }>("select account_id from people where id = $1", [personId]);
  if (owner.rows[0]?.account_id !== accountId) return null;
  await db.writeInfra(`contact.found:${personId}:${crypto.randomUUID()}`, async (tx) => {
    await tx.query(
      `update people set role_reason = $2, source_claim_ids = $3::uuid[], email_status = $4,
              email_verified_via = $5, email_checked_at = case when $6 then now() else email_checked_at end, role_tag = $7
        where id = $1`,
      [personId, c.role_reason, k.cardIds, status, via, c.email ? true : false, k.roleTag],
    );
  });
  return { personId, name: c.name, roleTag: k.roleTag, fn, roleReason: c.role_reason, cardIds: k.cardIds, emailStatus: status };
}

/** Picks the stage's contacts: one per role (pre-seed, seed), 3–5 across functions at Series A+. */
function pickForStage(stage: CompanyStage, checked: Checked[]): Checked[] {
  if (stage !== "series_a_plus") {
    const byRole = new Map<string, Checked>();
    for (const k of checked) if (!byRole.has(k.roleTag)) byRole.set(k.roleTag, k);
    return [...byRole.values()].slice(0, MAX_CONTACTS[stage]);
  }
  return checked.slice(0, MAX_CONTACTS[stage]);
}

export async function runContactFinder(db: Db, deps: ContactFinderDeps, args: { ws: string; accountId: string; nowMs: number }): Promise<ContactFinderResult> {
  const empty = (stopReason: string | null, disqualifier: string | null = null): ContactFinderResult => ({
    contacts: [],
    buyingGroup: { rolesFound: [], rolesMissing: [] },
    disqualifier,
    stopReason,
  });
  const g = await gather(db, deps, args.ws, args.accountId, args.nowMs);
  if ("stop" in g) return empty(g.stop);
  const roles = [...STAGE_ROLES[g.stage]];
  const input: MapRolesInput = { stage: g.stage, roles, candidates: g.candidates };
  let raw: unknown;
  try {
    raw = await loggedCall(db, args.ws, "contact_finder", input, () => deps.mapRoles(input));
  } catch {
    return empty(CONTACT_MESSAGES.output);
  }
  const checked = checkContacts(raw, g, roles);
  if (checked === null) return empty(CONTACT_MESSAGES.output);

  const ctx = agentCtx(args.ws);
  const contacts: FoundContact[] = [];
  let i = 0;
  for (const k of pickForStage(g.stage, checked)) {
    const stored = await storeContact(db, deps, ctx, args.accountId, k, `contact:${args.accountId}:${crypto.randomUUID()}:${i++}`);
    if (stored) contacts.push(stored);
  }
  const rolesFound = [...new Set(contacts.map((c) => c.roleTag))];
  const rolesMissing = roles.filter((r) => !rolesFound.includes(r));

  const disqualifier = contacts.length === 0 ? NO_REACHABLE_PERSON : null;
  await db.writeInfra(`contact.finder:${args.accountId}:${crypto.randomUUID()}`, async (tx) => {
    if (disqualifier) {
      await tx.query("update accounts set disqualifier = $3 where id::text = $2 and workspace_id = $1 and disqualifier is null", [args.ws, args.accountId, disqualifier]);
    } else {
      await tx.query("update accounts set disqualifier = null where id::text = $2 and workspace_id = $1 and disqualifier = $3", [args.ws, args.accountId, NO_REACHABLE_PERSON]);
    }
    await retierWith(tx, args.ws, args.accountId);
  });
  return { contacts, buyingGroup: { rolesFound, rolesMissing }, disqualifier, stopReason: null };
}

/** PERSON.find_more: one more contact who isn't on the account yet, or a plain "no one else". */
export async function findAnotherContact(
  db: Db,
  ctx: ActionContext,
  deps: ContactFinderDeps,
  args: { accountId: string; nowMs: number; idempotencyId: string },
): Promise<{ ok: true; personId: string | null; message: string } | { ok: false; message: string }> {
  if (ctx.role !== "owner") return { ok: false, message: "You don't have permission to do that." };
  const g = await gather(db, deps, ctx.ws, args.accountId, args.nowMs);
  if ("stop" in g) return { ok: false, message: g.stop };
  const input: MapRolesInput = { stage: g.stage, roles: [...STAGE_ROLES[g.stage]], candidates: g.candidates };
  let raw: unknown;
  try {
    raw = await loggedCall(db, ctx.ws, "contact_finder", input, () => deps.mapRoles(input));
  } catch {
    return { ok: false, message: CONTACT_MESSAGES.output };
  }
  const checked = checkContacts(raw, g, ALL_ROLES);
  if (checked === null) return { ok: false, message: CONTACT_MESSAGES.output };
  const known = new Set(
    (await db.query<{ n: string }>("select lower(btrim(name)) as n from people where account_id = $1 and workspace_id = $2", [args.accountId, ctx.ws])).rows.map((r) => r.n),
  );
  for (const k of checked) {
    if (known.has(k.c.name.trim().toLowerCase())) continue;
    const stored = await storeContact(db, deps, ctx, args.accountId, k, `${args.idempotencyId}:person`);
    if (stored) {
      await db.writeInfra(`contact.more:${args.accountId}:${crypto.randomUUID()}`, async (tx) => {
        await tx.query("update accounts set disqualifier = null where id::text = $2 and workspace_id = $1 and disqualifier = $3", [ctx.ws, args.accountId, NO_REACHABLE_PERSON]);
        await retierWith(tx, ctx.ws, args.accountId);
      });
      return { ok: true, personId: stored.personId, message: CONTACT_MESSAGES.found(stored.name) };
    }
  }
  return { ok: true, personId: null, message: CONTACT_MESSAGES.none };
}
