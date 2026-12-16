/**
 * Agent 5, the Hypothesis + Why writer (AGENTS §3 agent 5, F-S2-22, BP-06).
 *
 * runWhyWriter(db, { write }, { ws, accountId, nowMs }) -> { ok: true } | { ok: false, gaps }
 *
 * In (what `write` is given): { stage, hypothesisHint: null, cards, proof }
 *  - cards: only this account's usable cards (bp06-cards: fresh, verified, not flagged Wrong,
 *    not from an injection-suspected source) as { cardId, claim, quote, url, publishedAt }.
 *  - proof: [] at pre-seed (pre-seed never claims proof); otherwise every proof item whose
 *    permission is not "none", as { proofId, outcome, permission, customer? }; `customer` is
 *    given only when the permission is "named".
 * Out (raw model JSON, validated here, never trusted):
 *  { hypothesis (<= 15 words), why_them: { text (<= 20 words), card_ids } | null,
 *    why_now: { text, card_ids, trigger_age_days } | null,
 *    seed / Series A+: why_you?: { text, proof_id | null, permission } | null
 *    pre-seed: what_youd_build?: { text, card_ids } | null, what_argues_against?: { text, card_ids } | "none found" | null,
 *    strength: Strong | Some | None, decision_headline (<= 12 words) }
 *  Extra keys, wrong types, a URL or markup in any text, or too many words: refused, nothing stored.
 * Code checks (a failed check is a gap, never a guess):
 *  - every row cites >= 1 card, and every cited card is one of this account's usable cards;
 *  - Why now: at least one cited card inside the trigger window (30 days, 90 for regulation);
 *  - Why you: the proof id was offered, its permission matches, and the text never names a
 *    customer whose permission is not "named"; pre-seed output with why_you is refused.
 * Writes one account_hypotheses row (unsourced rows stored as null; `rows` = the validated rows
 * in page order as { label, text, cardIds }, `headline` = decision_headline). With a gap in Why them or
 * Why now (or any other row) the account is held at tier B/C (an A becomes B) and the gaps are
 * returned; the review gate (account_review_gaps) keeps it out of review.
 */
import { z } from "zod";
import type { Db } from "../db/open";
import type { CompanyStage } from "../contracts/stage-config";
import { readCurrentStage } from "../stage/config";
import { retierWith, FRESH_REGULATION_DAYS, FRESH_TRIGGER_MAX_DAYS } from "../research/tiers";
import { loggedCall, usableCards, wordCount, type UsableCard } from "./bp06-cards";
import { hasUrlOrMarkup } from "../compliance/qx-validate";

z.config({ jitless: true });

export interface WriterCard {
  cardId: string;
  claim: string;
  quote: string;
  url: string;
  publishedAt: string | null;
}
export interface WriterProof {
  proofId: string;
  outcome: string;
  permission: "named" | "logo" | "anonymized";
  customer?: string;
}
export interface WriterInput {
  stage: CompanyStage;
  cards: WriterCard[];
  proof: WriterProof[];
}
export interface WhyWriterDeps {
  /** Raw model JSON (AGENTS §3 agent 5 "Out"). */
  write(input: WriterInput): Promise<unknown>;
}
export type WhyWriterResult = { ok: true } | { ok: false; gaps: string[] };

export const WHY_GAPS = {
  output: "The writer's answer couldn't be used, so nothing was saved.",
  noAccount: "That company isn't in your list.",
  noStage: "Pick your stage first.",
  whyThem: "Why them: we couldn't confirm it with a current source.",
  whyNow: "Why now: we couldn't confirm a recent trigger with a current source.",
  build: "What you'd build together: we couldn't tie it to a source.",
  against: "What argues against: we couldn't tie it to a source.",
  proof: "Why you: that proof can't be used at its permission level.",
} as const;

const text = (maxWords: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(400)
    .refine((s) => wordCount(s) <= maxWords && !hasUrlOrMarkup(s));
const cardIds = z.array(z.string().max(64)).max(10);
const Row = (maxWords: number) => z.strictObject({ text: text(maxWords), card_ids: cardIds });
const NowRow = z.strictObject({ text: text(30), card_ids: cardIds, trigger_age_days: z.number().int().min(0).max(3650).nullable() });
const YouRow = z.strictObject({ text: text(30), proof_id: z.string().max(64).nullable(), permission: z.enum(["named", "logo", "anonymized", "none"]) });
const Strength = z.string().max(10).transform((s) => s.trim().toLowerCase()).pipe(z.enum(["strong", "some", "none"]));
const common = {
  hypothesis: text(15),
  why_them: Row(20).nullable(),
  why_now: NowRow.nullable(),
  strength: Strength,
  decision_headline: text(12),
};
const SeedOut = z.strictObject({ ...common, why_you: YouRow.nullable().optional() });
const PreSeedOut = z.strictObject({
  ...common,
  what_youd_build: Row(30).nullable().optional(),
  what_argues_against: z.union([Row(30), z.literal("none found")]).nullable().optional(),
});

interface ProofRow {
  id: string;
  outcome_metric: string;
  permission: "named" | "logo" | "anonymized" | "none";
  customer_name: string | null;
}

export async function runWhyWriter(db: Db, deps: WhyWriterDeps, args: { ws: string; accountId: string; nowMs: number }): Promise<WhyWriterResult> {
  const { ws, accountId, nowMs } = args;
  const acct = await db.query<{ id: string }>("select id from accounts where id::text = $1 and workspace_id = $2", [accountId, ws]);
  if (!acct.rows[0]) return { ok: false, gaps: [WHY_GAPS.noAccount] };
  const stage = await readCurrentStage(db, ws);
  if (!stage) return { ok: false, gaps: [WHY_GAPS.noStage] };

  const cards = await usableCards(db, ws, accountId, nowMs);
  const byId = new Map<string, UsableCard>(cards.map((c) => [c.cardId, c]));
  const allProof = (
    await db.query<ProofRow>("select id, outcome_metric, permission, customer_name from proof_items where workspace_id = $1 order by created_at, id", [ws])
  ).rows;
  // Pre-seed never claims proof: the writer is not even given any. "none" is never offered.
  const offered: WriterProof[] =
    stage === "pre_seed"
      ? []
      : allProof
          .filter((p) => p.permission !== "none")
          .map((p) => ({
            proofId: p.id,
            outcome: p.outcome_metric,
            permission: p.permission as WriterProof["permission"],
            ...(p.permission === "named" && p.customer_name ? { customer: p.customer_name } : {}),
          }));

  const input: WriterInput = {
    stage,
    cards: cards.map((c) => ({ cardId: c.cardId, claim: c.claim, quote: c.quote, url: c.url, publishedAt: c.publishedAt })),
    proof: offered,
  };
  let raw: unknown;
  try {
    raw = await loggedCall(db, ws, "why_writer", input, () => deps.write(input));
  } catch {
    return { ok: false, gaps: [WHY_GAPS.output] };
  }
  const parsed = (stage === "pre_seed" ? PreSeedOut : SeedOut).safeParse(raw);
  if (!parsed.success) return { ok: false, gaps: [WHY_GAPS.output] };
  const out = parsed.data as z.infer<typeof SeedOut> & z.infer<typeof PreSeedOut>;

  /** The first cited card when every cited card is usable (and the extra test passes), else null. */
  const sourced = (ids: string[] | undefined, extra: (c: UsableCard) => boolean = () => true): string | null => {
    if (!ids || ids.length === 0) return null;
    const hit = ids.map((id) => byId.get(id));
    if (hit.some((c) => c === undefined)) return null;
    if (!hit.some((c) => extra(c!))) return null;
    return hit[0]!.cardId;
  };
  const inWindow = (c: UsableCard) => c.ageDays <= (c.regulation ? FRESH_REGULATION_DAYS : FRESH_TRIGGER_MAX_DAYS);

  const gaps: string[] = [];
  const themClaim = sourced(out.why_them?.card_ids);
  if (!themClaim) gaps.push(WHY_GAPS.whyThem);
  const nowClaim = sourced(out.why_now?.card_ids, inWindow);
  if (!nowClaim) gaps.push(WHY_GAPS.whyNow);

  let proofId: string | null = null;
  let againstClaim: string | null = null;
  let againstNone = false;
  if (stage === "pre_seed") {
    if (out.what_youd_build && !sourced(out.what_youd_build.card_ids)) gaps.push(WHY_GAPS.build);
    if (out.what_argues_against === "none found") againstNone = true;
    else if (out.what_argues_against) {
      againstClaim = sourced(out.what_argues_against.card_ids);
      if (!againstClaim) gaps.push(WHY_GAPS.against);
    }
  } else if (out.why_you) {
    const you = out.why_you;
    // A customer whose permission is not "named" is never named, in any row (DATA_MODEL proof_items).
    const hidden = allProof.filter((p) => p.permission !== "named" && p.customer_name).map((p) => p.customer_name!.toLowerCase());
    const texts = [out.hypothesis, out.why_them?.text, out.why_now?.text, you.text, out.decision_headline].filter(Boolean).join(" ").toLowerCase();
    if (hidden.some((name) => texts.includes(name))) return { ok: false, gaps: [WHY_GAPS.proof] };
    if (you.proof_id !== null) {
      const p = offered.find((x) => x.proofId === you.proof_id);
      if (!p || p.permission !== you.permission) return { ok: false, gaps: [WHY_GAPS.proof] };
      proofId = p.proofId;
    }
  }

  // The validated rows, in page order, exactly as the account page shows them. An unsourced
  // Why them / Why now row is left out (the page shows its gap note instead).
  const rows: { label: string; text: string; cardIds: string[] }[] = [];
  if (themClaim && out.why_them) rows.push({ label: "Why them", text: out.why_them.text, cardIds: out.why_them.card_ids });
  if (nowClaim && out.why_now) rows.push({ label: "Why now", text: out.why_now.text, cardIds: out.why_now.card_ids });
  if (stage === "pre_seed") {
    if (out.what_youd_build && sourced(out.what_youd_build.card_ids))
      rows.push({ label: "What you'd build together", text: out.what_youd_build.text, cardIds: out.what_youd_build.card_ids });
    if (againstNone) rows.push({ label: "What argues against", text: "None found", cardIds: [] });
    else if (againstClaim && out.what_argues_against && out.what_argues_against !== "none found")
      rows.push({ label: "What argues against", text: out.what_argues_against.text, cardIds: out.what_argues_against.card_ids });
  } else if (out.why_you) {
    rows.push({ label: "Why you", text: out.why_you.text, cardIds: [] });
  }

  await db.writeInfra(`why_writer:${accountId}:${crypto.randomUUID()}`, async (tx) => {
    // BP-25 (D583): a rewrite without its own answer keeps the founder's What argues against.
    let note: string | null = null;
    if (!againstClaim && !againstNone) {
      const prev = await tx.query<{ c: string | null; f: boolean; note: string | null }>(
        "select against_claim as c, against_none_found as f, against_none_note as note from account_hypotheses where account_id::text = $1 and workspace_id = $2 order by created_at desc, id desc limit 1",
        [accountId, ws],
      );
      if (prev.rows[0]) {
        againstClaim = prev.rows[0].c;
        againstNone = !!prev.rows[0].f;
        note = prev.rows[0].note;
      }
    }
    await tx.query(
      `insert into account_hypotheses
         (workspace_id, account_id, sentence, why_them_claim, why_now_claim, why_you_proof, against_claim, against_none_found, against_none_note, rows, headline)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11)`,
      [ws, accountId, out.hypothesis, themClaim, nowClaim, proofId, againstClaim, againstNone, note, JSON.stringify(rows), out.decision_headline],
    );
    if (gaps.length > 0) {
      // Held at tier B/C (AGENTS §3 agent 5 "Fail"): never A without a sourced Why them and Why now.
      const tier = await retierWith(tx, ws, accountId);
      if (tier === "A") await tx.query("update accounts set tier = 'B' where id::text = $1 and workspace_id = $2", [accountId, ws]);
    }
  });
  return gaps.length > 0 ? { ok: false, gaps } : { ok: true };
}
