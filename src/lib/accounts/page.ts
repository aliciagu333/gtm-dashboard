/**
 * The account page read model (F-S2-04, F-S2-06, F-S2-07, F-S2-22; SCREENS_SPEC §4): the header
 * lines (Why now, Why them, Best person) each tied to a card, the hypothesis rows, every card, the
 * 10 criteria, the people and the domain flags. Read-only; every write is an action elsewhere.
 *
 * Names are cleaned for display (UI-62: no zero-width or bidi controls, NFC) and a person line
 * isolates each name so right-to-left text cannot reorder it (UI-93). A missing fact is named
 * ("We couldn't confirm …"), never "N/A".
 */
import type { PgClient } from "../db/client";
import { accountCards, type EvidenceCardView } from "../evidence/cards";
import { evidenceStrength, type EvidenceStrength, type StrengthWord } from "../evidence/strength";

type Reader = Pick<PgClient, "query">;

export type CriterionState = "met" | "not_met" | "unknown";

export interface HeaderLine {
  text: string | null;
  cardId: string | null;
  gap: string | null;
}

export interface WhyRow {
  label: string;
  text: string;
  cardIds: string[];
  gap: string | null;
}

export interface CriterionView {
  position: number;
  label: string;
  required: boolean;
  state: CriterionState;
  url: string | null;
  date: string | null;
  strength: StrengthWord;
  gap: string | null;
  cardId: string | null;
}

/** A contact on the page. `line` is display-only (a getter, so it never travels as data). */
export interface PersonView {
  personId: string;
  name: string;
  company: string;
  title: string | null;
  roleReason: string | null;
  emailStatus: string;
  region: string | null;
  cardIds: string[];
  /** "{Name} · {Company}" with each part in its own direction isolate (UI-93). */
  line: string;
}

export interface AccountPageView {
  accountId: string;
  company: string;
  domain: string;
  stage: string | null;
  tier: string | null;
  status: string;
  /** "Meets N of 10" (never a percentage). */
  fit: string;
  hypothesis: string | null;
  /** The decision headline ("Reach out to Acme this week"), when the writer gave one. */
  headline: string | null;
  headers: { whyNow: HeaderLine; whyThem: HeaderLine; bestPerson: HeaderLine };
  rows: WhyRow[];
  cards: Omit<EvidenceCardView, "host" | "injectionSuspected" | "position">[];
  criteria: CriterionView[];
  people: PersonView[];
  flags: { parked: boolean; redirectedTo: string | null };
  strength: EvidenceStrength;
}

// Zero-width, bidi embedding/override/isolate controls, BOM and soft hyphen (UI-62).
const INVISIBLE = /[­​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;

/** Display form of a scraped or typed name: NFC, invisible controls removed, spaces collapsed. */
export function cleanName(raw: string | null | undefined): string {
  return (raw ?? "").normalize("NFC").replace(INVISIBLE, "").replace(/\s+/g, " ").trim();
}

/** First-strong isolate around one name (U+2068 … U+2069). */
export function isolate(text: string): string {
  return `⁨${text}⁩`;
}

const gapFor = (what: string): string => `We couldn't confirm ${what}`;

function lowerFirst(s: string): string {
  return s.length > 0 ? s[0].toLowerCase() + s.slice(1) : s;
}

interface AccountRow {
  id: string;
  name: string;
  domain_norm: string;
  status: string;
  tier: string | null;
  stage: string | null;
  disqualifier: string | null;
  research_stop_reason: string | null;
  extra: Record<string, unknown> | null;
}

interface HypRow {
  sentence: string;
  why_them_claim: string | null;
  why_now_claim: string | null;
  why_you_proof: string | null;
  against_claim: string | null;
  against_none_found: boolean;
  against_none_note: string | null;
  extra: Record<string, unknown> | null;
  proof_outcome: string | null;
  proof_customer: string | null;
  proof_permission: string | null;
}

/** WEB-33 / WEB-34 flags, read from whichever columns the researcher records them in. */
function domainFlags(a: AccountRow): { parked: boolean; redirectedTo: string | null } {
  const extra = a.extra ?? {};
  const reason = `${a.research_stop_reason ?? ""} ${a.disqualifier ?? ""}`.toLowerCase();
  const flag = typeof extra.domain_flag === "string" ? extra.domain_flag : null;
  const parked = flag === "parked" || extra.domain_parked === true || /\bparked\b|for sale/.test(reason);
  let redirectedTo: string | null = null;
  for (const k of ["redirected_to", "redirect_to", "redirect_domain"]) {
    if (typeof extra[k] === "string" && extra[k]) {
      redirectedTo = extra[k] as string;
      break;
    }
  }
  if (!redirectedTo) {
    const m = /redirect(?:ed|s)?\s*(?:to|:)\s*([a-z0-9.-]+\.[a-z]{2,})/i.exec(`${a.research_stop_reason ?? ""}`);
    if (m) redirectedTo = m[1].toLowerCase();
  }
  return { parked, redirectedTo };
}

function str(x: unknown): string | null {
  return typeof x === "string" && x.trim() ? x : null;
}

function ids(x: unknown): string[] {
  return Array.isArray(x) ? x.filter((v): v is string => typeof v === "string") : [];
}

export async function readAccountPage(db: Reader, ws: string, accountId: string): Promise<AccountPageView> {
  const a = (
    await db.query<AccountRow>(
      `select a.id, a.name, a.domain_norm, a.status, a.tier, w.current_stage as stage, a.disqualifier, a.research_stop_reason,
              to_jsonb(a) as extra
         from accounts a join workspaces w on w.id = a.workspace_id
        where a.id::text = $2 and a.workspace_id::text = $1`,
      [ws, accountId],
    )
  ).rows[0];
  if (!a) throw new Error("account not found in this workspace");
  const company = cleanName(a.name);
  const allCards = await accountCards(db, ws, accountId);
  const byId = new Map(allCards.map((c) => [c.cardId, c]));
  const usable = (id: string | null | undefined) => {
    const c = id ? byId.get(id) : undefined;
    return c && !c.wrong && !c.stale ? c : undefined;
  };

  // The 10 criteria of the active rubric with this account's latest check.
  const crit = await db.query<{
    position: number;
    label: string;
    required: boolean;
    state: CriterionState | null;
    claim_id: string | null;
    expired: boolean | null;
  }>(
    `select c.position, c.label, c.required, k.state, k.claim_id, (k.expires_at is not null and k.expires_at < now()) as expired
       from accounts a
       join workspaces w on w.id = a.workspace_id
       join agent_configs g on g.workspace_id = a.workspace_id and g.stage = w.current_stage
       join icp_criteria c on c.rubric_id = g.rubric_id
       left join lateral (
         select k.state, k.claim_id, k.expires_at from criterion_checks k
          where k.account_id = a.id and k.criterion_id = c.id
          order by k.checked_at desc, k.updated_at desc limit 1
       ) k on true
      where a.id::text = $2 and a.workspace_id::text = $1
        and g.version = (select max(x.version) from agent_configs x where x.workspace_id = a.workspace_id and x.stage = w.current_stage)
      order by c.position`,
    [ws, accountId],
  );
  const criteria: CriterionView[] = crit.rows.map((k) => {
    const state: CriterionState = k.state ?? "unknown";
    const card = state === "unknown" ? undefined : k.claim_id ? byId.get(k.claim_id) : undefined;
    const label = k.label;
    return {
      position: Number(k.position),
      label,
      required: k.required === true,
      state,
      url: card && !card.sourceGone ? card.url : null,
      date: card ? card.publishedAt : null,
      strength: card ? "Some" : "None",
      gap: state === "unknown" ? gapFor(lowerFirst(label)) : null,
      cardId: card ? card.cardId : null,
    };
  });
  const met = crit.rows.filter((k) => k.state === "met" && k.claim_id && !k.expired).length;

  // Account strength: independent hosts behind its met, fresh, not-Wrong evidence.
  const hosts = new Set<string>();
  for (const k of crit.rows) {
    if (k.state !== "met" || k.expired || !k.claim_id) continue;
    const c = byId.get(k.claim_id);
    if (c && !c.wrong && !c.sourceGone) hosts.add(c.host.replace(/^www\./, ""));
  }
  const strength = evidenceStrength(hosts.size);

  // Newest hypothesis (agent 5).
  const h = (
    await db.query<HypRow>(
      `select h.sentence, h.why_them_claim, h.why_now_claim, h.why_you_proof, h.against_claim, h.against_none_found,
              h.against_none_note, to_jsonb(h) as extra,
              p.outcome_metric as proof_outcome, p.customer_name as proof_customer, p.permission as proof_permission
         from account_hypotheses h
         left join proof_items p on p.id = h.why_you_proof and p.workspace_id = h.workspace_id
        where h.account_id::text = $2 and h.workspace_id::text = $1
        order by h.created_at desc, h.id desc limit 1`,
      [ws, accountId],
    )
  ).rows[0];
  const extra = h?.extra ?? {};
  // The writer's validated rows as shown (account_hypotheses.rows); card ids kept only when they
  // are this account's usable cards.
  const storedRows: WhyRow[] = (Array.isArray(extra.rows) ? (extra.rows as unknown[]) : []).flatMap((x) => {
    const r = x as { label?: unknown; text?: unknown; cardIds?: unknown };
    const label = str(r?.label);
    const text = str(r?.text);
    if (!label || !text) return [];
    return [{ label, text, cardIds: ids(r.cardIds).filter((id) => usable(id)), gap: null }];
  });
  const storedText = (label: string) => storedRows.find((r) => r.label === label)?.text ?? null;

  const line = (claimId: string | null | undefined, label: string, what: string): HeaderLine => {
    const c = usable(claimId);
    if (!c) return { text: null, cardId: null, gap: gapFor(what) };
    return { text: storedText(label) ?? c.claim, cardId: c.cardId, gap: null };
  };
  const whyThem = line(h?.why_them_claim, "Why them", "why they need you");
  const whyNow = line(h?.why_now_claim, "Why now", "why now is the time");

  // People (agent 6), oldest first; the best person is the first one found on a card.
  const ppl = await db.query<{
    id: string;
    name: string;
    title: string | null;
    role_reason: string | null;
    email_status: string;
    region: string | null;
    source_claim_ids: string[] | null;
  }>(
    `select id, name, title, role_reason, email_status, region, source_claim_ids
       from people where account_id::text = $2 and workspace_id::text = $1
      order by created_at, id`,
    [ws, accountId],
  );
  const people = ppl.rows.map(
    (p) =>
      ({
        personId: p.id,
        name: cleanName(p.name),
        company,
        title: p.title ? cleanName(p.title) : null,
        roleReason: p.role_reason,
        emailStatus: p.email_status,
        region: p.region,
        cardIds: ids(p.source_claim_ids).filter((id) => byId.has(id)),
        line: `${isolate(cleanName(p.name))} · ${isolate(company)}`,
      }) satisfies PersonView,
  );
  let bestPerson: HeaderLine = { text: null, cardId: null, gap: gapFor("who to contact yet") };
  for (const p of people) {
    const c = p.cardIds.map((id) => usable(id)).find(Boolean);
    if (!c) continue;
    const who = p.title ? `${p.name}, ${p.title}` : p.name;
    bestPerson = { text: p.roleReason ? `${who}: ${p.roleReason}` : who, cardId: c.cardId, gap: null };
    break;
  }

  // Rows: Why them and Why now (a gap reads as a gap), then the writer's stored rows (Why you, or
  // pre-seed's "What you'd build together" and "What argues against"); before the writer has
  // stored rows, the rest is rebuilt from the proof and against ids. Pre-seed never shows proof.
  const row = (label: string, l: HeaderLine): WhyRow => ({ label, text: l.text ?? l.gap ?? "", cardIds: l.cardId ? [l.cardId] : [], gap: l.gap });
  const rows: WhyRow[] = [row("Why them", whyThem), row("Why now", whyNow)];
  const preSeed = a.stage === "pre_seed";
  const rest = storedRows.filter((r) => r.label !== "Why them" && r.label !== "Why now" && !(preSeed && r.label === "Why you"));
  if (rest.length > 0) {
    rows.push(...rest);
  } else if (preSeed) {
    const build = gapFor("what you'd build together yet");
    rows.push({ label: "What you'd build together", text: build, cardIds: [], gap: build });
    const against = usable(h?.against_claim);
    if (against) {
      rows.push({ label: "What argues against", text: against.claim, cardIds: [against.cardId], gap: null });
    } else if (h?.against_none_found) {
      rows.push({ label: "What argues against", text: h.against_none_note?.trim() || "We found nothing that argues against this.", cardIds: [], gap: null });
    } else {
      const g = gapFor("what argues against this yet");
      rows.push({ label: "What argues against", text: g, cardIds: [], gap: g });
    }
  } else {
    // Proof only within its permission level: a customer is named only with "named" permission.
    let text: string | null = null;
    if (h?.why_you_proof && h.proof_permission && h.proof_permission !== "none" && h.proof_outcome) {
      text = h.proof_permission === "named" && h.proof_customer ? `${cleanName(h.proof_customer)}: ${h.proof_outcome}` : h.proof_outcome;
    }
    const g = gapFor("a customer result to point to yet");
    rows.push({ label: "Why you", text: text ?? g, cardIds: [], gap: text ? null : g });
  }

  return {
    accountId: a.id,
    company,
    domain: a.domain_norm,
    stage: a.stage,
    tier: a.tier,
    status: a.status,
    fit: `Meets ${met} of 10`,
    hypothesis: h?.sentence ?? null,
    headline: str(extra.headline),
    headers: { whyNow, whyThem, bestPerson },
    rows,
    cards: allCards.map(({ host: _h, injectionSuspected: _i, position: _p, ...c }) => c),
    criteria,
    people,
    flags: domainFlags(a),
    strength,
  };
}
