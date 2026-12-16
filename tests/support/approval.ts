import type { Db } from "./db";
import { seedAccount, seedLegalIdentity, goodDraft, LEGAL, SENDER, T0 } from "./drafting";
import { renderFooter } from "../../src/lib/compliance/footer";

// BP-09 test helpers: who is approving (GC-A1/GC-A6 inputs), a ready sequence awaiting the Owner,
// fit facts for bulk approve (GC-A4/GC-A5) and "first step sent" for Undo (GC-A9).
// The seeds write the DATA_MODEL §3b/§3c tables that BP-05a, BP-06 and BP-07 create. A builder may
// widen these helpers to match those prompts' exact columns (D145), never an assertion.

const EU = new Set(["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"]);
function regionBucket(code: string): string {
  const c = code.toUpperCase();
  if (c === "US") return "us";
  if (c === "GB" || c === "UK") return "uk";
  if (c === "CA") return "ca";
  return EU.has(c) ? "eu" : "other";
}

export const FOUNDER_EMAIL = "founder@lane.example.com";
const DAY = 86_400_000;
let domainSeq = 0;

/**
 * The approval context. GC-A1: only the active Owner, signed in with Google in this browser,
 * acting through a click (or the deck's A key, which is a user gesture), can approve. A job or
 * an agent never can (GC-A6).
 */
export interface ApprovalCtx {
  role: "owner" | "admin" | "member" | "viewer";
  ws: string;
  actorId: string | null;
  actorKind: "user" | "job" | "agent";
  gesture: "click" | "key" | null;
  session: { signedIn: boolean; email: string } | null;
}

export const approverCtx = (ws: string, over: Partial<ApprovalCtx> = {}): ApprovalCtx => ({
  role: "owner",
  ws,
  actorId: null,
  actorKind: "user",
  gesture: "click",
  session: { signedIn: true, email: FOUNDER_EMAIL },
  ...over,
});
export const jobCtx = (ws: string) => approverCtx(ws, { actorKind: "job", gesture: null });
export const agentCtx = (ws: string) => approverCtx(ws, { actorKind: "agent", gesture: null });

/** A good first-touch body with the full legal footer (passes BP-07's ready trigger). */
export function emailBody(variant = ""): string {
  const d = goodDraft();
  const text = d.sentences.map((s) => s.text).join(" ");
  return [d.greeting, variant ? `${text} ${variant}` : text, d.signoff, renderFooter(LEGAL, SENDER)].join("\n\n");
}

export interface SeededSequence {
  ws: string;
  accountId: string;
  personId: string;
  sequenceId: string;
  stepIds: string[];
  version: number;
}

/**
 * One account awaiting the Owner with a ready sequence: `steps` emails (days 0, 4, 9, 15 …) to
 * one person, plus `linkedin` LinkedIn steps the founder sends. Recipient title and region are
 * knobs for the F-S3-15 unusual items.
 */
/** BP-25 (D583): the founder's note behind a seeded "None found". */
export const NONE_FOUND_NOTE = "Checked reviews and forums: nothing argues against.";

export async function seedSequence(
  db: Db,
  o: { steps?: number; linkedin?: number; domain?: string; personName?: string; title?: string; region?: string; legal?: boolean } = {},
): Promise<SeededSequence> {
  const s = await seedAccount(db, { status: "awaiting_owner", domain: o.domain ?? `acct-${++domainSeq}.example.com` });
  if (o.legal !== false) {
    const has = await db.query("select 1 from legal_identity where workspace_id = $1", [s.ws]);
    if (has.rows.length === 0) await seedLegalIdentity(db, s.ws);
  }
  await db.query("update people set name = $2, title = $3, region = $4 where id = $1", [
    s.personId,
    o.personName ?? "Dana Reyes",
    o.title ?? "Head of Support",
    // people.region holds BP-05a's buckets (us/eu/uk/ca/other/unknown); D412 widens the seed (D145).
    regionBucket(o.region ?? "US"),
  ]);
  const seq = (
    await db.query<{ id: string }>("insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 1, 'draft') returning id", [s.ws, s.accountId])
  ).rows[0].id;
  const offsets = [0, 4, 9, 15, 22, 30, 39, 49, 60, 72];
  const stepIds: string[] = [];
  const nEmail = o.steps ?? 3;
  const total = nEmail + (o.linkedin ?? 0);
  for (let i = 0; i < total; i++) {
    const channel = i < nEmail ? "email" : "linkedin_manual"; // BP-07's channel names (D145)
    const id = (
      await db.query<{ id: string }>(
        "insert into sequence_steps (workspace_id, sequence_id, person_id, step_no, day_offset, channel, status, idempotency_key) values ($1, $2, $3, $4, $5, $6, 'draft', $7) returning id",
        [s.ws, seq, s.personId, i + 1, offsets[i % offsets.length] + Math.floor(i / offsets.length) * 80, channel, `${seq}-${i + 1}`],
      )
    ).rows[0].id;
    const subject = i === 0 ? "support onboarding" : "Re: support onboarding";
    const body = channel === "email" ? emailBody(i === 0 ? "" : `Note ${i + 1}.`) : "Hi Dana, saw the onboarding post. Worth a short chat?";
    await db.query("insert into message_bodies (workspace_id, step_id, subject, body, author, claim_ids) values ($1, $2, $3, $4, 'agent', '{}')", [s.ws, id, subject, body]);
    await db.query("update sequence_steps set status = 'ready' where id = $1", [id]);
    stepIds.push(id);
  }
  await db.query("update sequences set status = 'ready' where id = $1", [seq]);
  // BP-25 (D583): the card answers What argues against ("None found" with a note), or the
  // database refuses the approval (support change, D145; no test changes).
  await db.query(
    "insert into account_hypotheses (workspace_id, account_id, sentence, against_none_found, against_none_note) values ($1, $2, 'Support load is growing fast', true, $3)",
    [s.ws, s.accountId, NONE_FOUND_NOTE],
  );
  return { ws: s.ws, accountId: s.accountId, personId: s.personId, sequenceId: seq, stepIds, version: 1 };
}


/**
 * Fit facts for GC-A4/GC-A5 (DATA_MODEL §3b): `met` of 10 criteria met with a source,
 * required criteria met or not, the Why now trigger's source age in days (fresh = ≤30, 90 in a
 * regulated workspace; D104, GC-J3), a sourced Why them + Why now, and the rubric's "Compliance"
 * criterion known or unknown.
 */
export async function seedFit(
  db: Db,
  s: { ws: string; accountId: string },
  o: { met?: number; requiredMet?: boolean; triggerAgeDays?: number; whySourced?: boolean; compliance?: "met" | "unknown"; nowMs?: number } = {},
) {
  const nowMs = o.nowMs ?? T0;
  const met = o.met ?? 8;
  let rubric = (await db.query<{ id: string }>("select id from icp_rubrics where workspace_id = $1 order by created_at desc limit 1", [s.ws])).rows[0]?.id;
  if (!rubric) {
    rubric = (await db.query<{ id: string }>("insert into icp_rubrics (workspace_id, stage) values ($1, 'seed') returning id", [s.ws])).rows[0].id;
    const labels = ["Support team", "Ticket volume", "Hiring support", "Compliance", "Help center", "Funding", "Region", "Tooling", "Growth", "Warm path"];
    for (let p = 1; p <= 10; p++) {
      await db.query("insert into icp_criteria (workspace_id, rubric_id, position, label, required, freshness_days) values ($1, $2, $3, $4, $5, 180)", [s.ws, rubric, p, labels[p - 1], p <= 2]);
    }
  }
  const crit = (await db.query<{ id: string; position: number; required: boolean; label: string }>("select id, position, required, label from icp_criteria where rubric_id = $1 order by position", [rubric])).rows;
  const age = o.triggerAgeDays ?? 10;
  const domain = (await db.query<{ domain_norm: string }>("select domain_norm from accounts where id = $1", [s.accountId])).rows[0].domain_norm;
  const src = (
    await db.query<{ id: string }>(
      "insert into sources (workspace_id, url, publisher, kind, host, provenance, outcome, snapshot_text, content_hash, signal, published_at, fetched_at) values ($1, $2, 'Example News', 'news', 'news.example.com', 'search', 'ok', $3, $4, 'news', to_timestamp($5 / 1000.0), to_timestamp($6 / 1000.0)) returning id",
      [s.ws, `https://news.example.com/${domain}/${age}`, `${domain} doubles its support team this quarter`, `h-${domain}-${age}`, nowMs - age * DAY, nowMs],
    )
  ).rows[0].id;
  const claim = (
    await db.query<{ id: string }>(
      "insert into evidence_claims (workspace_id, subject, field, claim_text, quote, source_id, stated_or_inferred, excerpt_found, quote_start, quote_end, checked_at) values ($1, $2, 'news_event', 'Doubling the support team', 'doubles its support team', $3, 'stated', true, 0, 24, now()) returning id",
      [s.ws, domain, src],
    )
  ).rows[0].id;
  let metLeft = met;
  for (const c of crit) {
    let state: "met" | "not_met" | "unknown" = "unknown";
    if (c.label === "Compliance" && o.compliance === "unknown") state = "unknown";
    else if (c.required && o.requiredMet === false) state = "not_met";
    else if (metLeft > 0) state = "met";
    if (state === "met") metLeft--;
    await db.query(
      "insert into criterion_checks (workspace_id, account_id, criterion_id, state, claim_id, source_date, checked_at, expires_at) values ($1, $2, $3, $4, $5, to_timestamp($6 / 1000.0), to_timestamp($7 / 1000.0), to_timestamp($8 / 1000.0))",
      [s.ws, s.accountId, c.id, state, state === "unknown" ? null : claim, nowMs - age * DAY, nowMs, nowMs + 150 * DAY],
    );
  }
  if (o.whySourced !== false) {
    await db.query(
      "insert into account_hypotheses (workspace_id, account_id, sentence, why_them_claim, why_now_claim, against_none_found, against_none_note) values ($1, $2, 'Support load is growing fast', $3, $3, true, $4)",
      [s.ws, s.accountId, claim, NONE_FOUND_NOTE],
    );
  }
  return { claimId: claim, sourceId: src };
}

/** A ready, eligible account for bulk approve. */
export async function seedEligible(db: Db, o: Parameters<typeof seedSequence>[1] & Parameters<typeof seedFit>[2] = {}) {
  const s = await seedSequence(db, o);
  await seedFit(db, s, o);
  return s;
}

/**
 * Mark step 1 sent the way BP-12b will (approved → scheduled → preflight → sending → sent) and
 * record the sends row, so "the first send is out" (GC-A9).
 */
export async function markFirstSent(db: Db, s: SeededSequence, nowMs = T0) {
  const step = s.stepIds[0];
  for (const st of ["scheduled", "preflight", "sending"]) await db.query("update sequence_steps set status = $2 where id = $1", [step, st]);
  await db.query("update sequence_steps set status = 'sent', sent_at = to_timestamp($2 / 1000.0) where id = $1", [step, nowMs]);
}

/** A sending mailbox (BP-03e) for the "new sending domain" unusual item (D410). */
export async function seedMailbox(db: Db, ws: string, opts: { address?: string; sentBefore?: boolean } = {}) {
  const address = opts.address ?? FOUNDER_EMAIL;
  const id = (await db.query<{ id: string }>("insert into mailboxes (workspace_id, address, capture_status) values ($1, $2, 'healthy') returning id", [ws, address])).rows[0].id;
  if (opts.sentBefore) {
    await db.query(
      "insert into sends (workspace_id, mailbox_id, kind, status, send_key, message_id, recipient, sent_at) values ($1, $2, 'manual_marked', 'sent', 'prior-1', '<prior-1@lane.example.com>', $3, to_timestamp($4 / 1000.0))",
      [ws, id, FOUNDER_EMAIL, T0 - 3 * DAY],
    );
  }
  return id;
}

export async function setRegulated(db: Db, ws: string, regulated = true) {
  await db.query("update workspaces set regulated = $2 where id = $1", [ws, regulated]);
}

export const count = async (db: Db, sql: string, params: unknown[] = []) => (await db.query<{ n: number }>(`select count(*)::int as n from (${sql}) x`, params)).rows[0].n;
