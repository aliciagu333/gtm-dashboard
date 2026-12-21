/**
 * BP-08 review deck (F-S3-06, F-S3-07): today's account sequences awaiting the Owner, one mixed
 * list sorted by recommendation. Verdicts (skip with a reason, later) are recorded once per card
 * version through the action wrapper (UI-07, UI-42, UI-52); a stale or already-reviewed card is
 * refused with `already_reviewed`. Nothing here sends (GC-A1): approval is BP-09, sending BP-12.
 * Reads BP-07's sequences, sequence_steps and message_bodies.
 */
import type { Db } from "../db/open";
import { toMs } from "./time";
import type { ActionContext } from "../db/action";
import { runAction } from "../db/action";
import { subscribeChanges, type ChangeChannel } from "../db/changes";
import { NEEDS_REVIEW } from "./copy";
import type { ItemKind } from "./build";

export const DECK_SKIP_REASONS = ["wrong_fit", "bad_timing", "already_talking", "other"] as const;
export type SkipReason = (typeof DECK_SKIP_REASONS)[number];
export const SKIP_REASON_LABELS: Record<SkipReason, string> = {
  wrong_fit: "Wrong fit",
  bad_timing: "Bad timing",
  already_talking: "Already talking",
  other: "Other",
};

export type Verdict = "skip" | "later";

export interface DeckCardView {
  id: string;
  version: number;
  kind: ItemKind;
  accountId: string;
  title: string;
  domain: string;
  tier: string | null;
  recommendation: number;
  statusWords: string;
  stepIds: string[];
  later: boolean;
  /** The stage config version the drafts were written under (BP-28's "What changed" badge); null if unknown. */
  configVersion: number | null;
}

export interface DeckView {
  cards: DeckCardView[];
  /** Cards set aside with Later, shown in the peek at the end. */
  peek: DeckCardView[];
  /** Of the ids the caller kept open, those now reviewed (UI-52 "Already reviewed"). */
  reviewedIds: string[];
  reviewedToday: number;
}

const TIER_SCORE: Record<string, number> = { A: 400, B: 300, C: 200, D: 100 };

interface Row {
  id: string;
  version: number;
  account_id: string;
  name: string;
  domain_norm: string;
  tier: string | null;
  trigger_at: string | Date | null;
  verdict: string | null;
  step_ids: string[] | null;
  later_at: string | Date | null;
  config_version: number | null;
}

export async function loadDeck(db: Pick<Db, "query">, ws: string, opts: { nowMs: number; keepReviewed?: string[] }): Promise<DeckView> {
  const r = await db.query<Row>(
    `select s.id, s.version, a.id as account_id, a.name, a.domain_norm, a.tier, a.trigger_at,
            ra.verdict, ra.created_at as later_at,
            st.step_ids, st.config_version
       from sequences s
       join accounts a on a.id = s.account_id
       left join review_actions ra on ra.subject_id = s.id and ra.subject_version = s.version
       left join lateral (
         select array_agg(q.id order by q.step_no) as step_ids,
                (select max(mb.config_version)::int from message_bodies mb where mb.step_id = any(array_agg(q.id))) as config_version
           from sequence_steps q where q.sequence_id = s.id
       ) st on true
      where s.workspace_id = $1 and s.status in ('draft', 'ready') and a.status = 'awaiting_owner'
        and (ra.verdict is null or ra.verdict = 'later')`,
    [ws],
  );
  const cards: DeckCardView[] = r.rows.map((x) => {
    const triggerBoost = x.trigger_at ? Math.max(0, 50 - Math.floor((opts.nowMs - toMs(x.trigger_at)) / 86_400_000)) : 0;
    return {
      id: x.id,
      version: Number(x.version),
      kind: "draft",
      accountId: x.account_id,
      title: x.name,
      domain: x.domain_norm,
      tier: x.tier,
      recommendation: (x.tier ? (TIER_SCORE[x.tier] ?? 0) : 0) + triggerBoost,
      statusWords: NEEDS_REVIEW,
      stepIds: x.step_ids ?? [],
      later: x.verdict === "later",
      configVersion: x.config_version == null ? null : Number(x.config_version),
    };
  });
  const laterAt = new Map(r.rows.filter((x) => x.verdict === "later").map((x) => [x.id, toMs(x.later_at as string)]));
  cards.sort((a, b) => {
    if (a.later !== b.later) return a.later ? 1 : -1;
    if (a.later && b.later) return (laterAt.get(a.id) ?? 0) - (laterAt.get(b.id) ?? 0);
    return b.recommendation - a.recommendation || a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
  });
  const reviewedIds = await reviewedAmong(db, opts.keepReviewed ?? []);
  const done = await db.query<{ n: number }>(
    "select count(*)::int as n from review_actions where workspace_id = $1 and created_at >= to_timestamp($2 / 1000.0)",
    [ws, opts.nowMs - 86_400_000],
  );
  return { cards, peek: cards.filter((c) => c.later), reviewedIds, reviewedToday: Number(done.rows[0]?.n ?? 0) };
}

/** Which of these shown cards were reviewed (any verdict but approve), in this tab or another (UI-52). */
async function reviewedAmong(db: Pick<Db, "query">, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const rv = await db.query<{ id: string }>(
    `select s.id from sequences s join review_actions ra on ra.subject_id = s.id and ra.subject_version = s.version
      where s.id = any($1::uuid[]) and ra.verdict is not null and ra.verdict <> 'approve'`,
    [ids],
  );
  return rv.rows.map((x) => x.id);
}

export type VerdictResult = { ok: true } | { ok: false; code: string; message: string };

const ALREADY: VerdictResult = { ok: false, code: "already_reviewed", message: "Already reviewed" };

class Already extends Error {}

export async function recordVerdict(
  db: Db,
  ctx: ActionContext,
  input: { itemId: string; version: number; verdict: Verdict; reason?: SkipReason; seconds?: number; openedEvidence?: boolean },
): Promise<VerdictResult> {
  if (input.verdict !== "skip" && input.verdict !== "later") return { ok: false, code: "invalid", message: "That isn't a verdict." };
  if (input.verdict === "skip" && !DECK_SKIP_REASONS.includes(input.reason as SkipReason)) {
    return { ok: false, code: "invalid", message: "Pick a reason to skip." };
  }
  try {
    const r = await runAction(db, ctx, {
      name: `deck.${input.verdict}`,
      idempotencyId: `deck:${input.itemId}:${input.version}:${input.verdict}`,
      subject: `sequence:${input.itemId}`,
      run: async (tx) => {
        const cur = await tx.query<{ version: number; status: string; account_id: string }>(
          "select version, status, account_id from sequences where id = $1 and workspace_id = $2 for update",
          [input.itemId, ctx.ws],
        );
        const s = cur.rows[0];
        if (!s || Number(s.version) !== input.version || !["draft", "ready"].includes(s.status)) throw new Already();
        const prior = await tx.query("select 1 from review_actions where subject_id = $1 and subject_version = $2", [input.itemId, input.version]);
        if (prior.rows.length) throw new Already();
        await tx.query(
          `insert into review_actions (workspace_id, subject_type, subject_id, subject_version, verdict, reason_code, seconds, opened_evidence, actor_id)
           values ($1, 'step', $2, $3, $4, $5, $6, $7, $8)`,
          [ctx.ws, input.itemId, input.version, input.verdict, input.verdict === "skip" ? input.reason : null, input.seconds ?? null, input.openedEvidence ?? false, ctx.actorId ?? null],
        );
        if (input.verdict === "skip") {
          // Learning signal (LEARNING.md): why the founder passed on this account. Reason code only.
          await tx.query(
            `insert into events (workspace_id, account_id, type, actor_kind, actor_id, subject, payload, source)
             values ($1, $2, 'skip', 'user', $3, $4, $5::jsonb, 'review_deck')`,
            [ctx.ws, s.account_id, ctx.actorId ?? null, `sequence:${input.itemId}`, JSON.stringify({ reason: input.reason, version: input.version })],
          );
        }
        return null;
      },
    });
    if (!r.ok) return r;
    if (!r.applied) return ALREADY; // the same verdict replayed (a second press, another tab)
    return { ok: true };
  } catch (e) {
    if (e instanceof Already) return ALREADY;
    if (e instanceof Error && /review_actions_one_verdict|duplicate key/.test(e.message)) return ALREADY;
    throw e;
  }
}

/**
 * Re-read the deck on every change notice (this tab or another), UI-04. Returns stop(), which
 * also carries reread() for when the shown cards change. `keepReviewed` may be a getter, so a
 * deck that shows more cards keeps its one subscription and its last view (D262).
 */
export function watchDeck(
  db: Pick<Db, "query">,
  ws: string,
  opts: { nowMs: number; channel?: ChangeChannel; keepReviewed?: string[] | (() => string[]) },
  onView: (d: DeckView) => void,
): (() => void) & { reread: () => void } {
  const keep = (): string[] => (typeof opts.keepReviewed === "function" ? opts.keepReviewed() : (opts.keepReviewed ?? []));
  let stopped = false;
  let running: Promise<void> = Promise.resolve();
  let last: DeckView | null = null;
  const reread = (): void => {
    running = running.then(async () => {
      if (stopped) return;
      try {
        const v = await loadDeck(db, ws, { nowMs: opts.nowMs, keepReviewed: keep() });
        last = v;
        if (!stopped) onView(v);
      } catch {
        // a failed re-read keeps the last view; the next notice tries again
      }
    });
  };
  // D262: another tab's verdict on a shown card (the notice names `sequence:<id>`) marks it "Already
  // reviewed" at once; the full re-read that follows replaces the view (UI-52 asks for 2 s, and a
  // database read from a second tab took over 1 s in WebKit). Marking early only disables the
  // card's actions, and the action wrapper refuses a second verdict anyway.
  const markReviewed = (ids: string[]): void => {
    const shown = new Set(keep());
    const hit = ids.filter((i) => i.startsWith("sequence:")).map((i) => i.slice("sequence:".length)).filter((id) => shown.has(id));
    if (!last || stopped || !hit.some((id) => !last!.reviewedIds.includes(id))) return;
    last = { ...last, reviewedIds: [...new Set([...last.reviewedIds, ...hit])] };
    onView(last);
  };
  const stop = subscribeChanges((n, from) => {
    if (!n.tables.some((t) => ["review_actions", "sequences", "sequence_steps", "message_bodies", "accounts"].includes(t))) return;
    // Only another tab's verdict: this tab's own approve must not flash "Already reviewed".
    if (!from.local && n.tables.includes("review_actions")) markReviewed(n.ids);
    reread();
  }, opts.channel ? { channel: opts.channel } : {});
  reread();
  return Object.assign(
    () => {
      stopped = true;
      stop();
    },
    { reread },
  );
}
