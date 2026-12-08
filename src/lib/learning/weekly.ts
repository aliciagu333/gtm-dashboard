/**
 * The weekly loop (LEARNING §4, D542, D544). Local jobs keyed by week: the lessons and rule
 * checks for a week run once (across tabs, and once at the next open if the app was closed over
 * Friday). The Last week card (Friday to Monday) and the weekly email carry the same content:
 * "Did last week's change work?", up to 3 lessons, and this week's plan as one structured
 * sentence linking to Today. Every sentence is rebuilt from structured fields (counts, metric,
 * period, label, change); a lesson's stored statement is never shown or emailed (LG-3). The
 * email goes only to the signed-in founder's own address through the founder-only channel
 * (notify-founder, D116 as amended by D118) and only while the app is open.
 */
import type { PgClient } from "../db/client";
import type { Db } from "../db/open";
import type { CompanyStage } from "../contracts/stage-config";
import type { StoredEvent } from "../contracts/events";
import { provider } from "../contracts/providers";
import { countOf, LABEL_WORDS, lessonLabel, posteriorSummary, probBetter, type EvidenceLabel } from "./stats";
import { weekIsoOf, previousWeekKey, inRange, localWeekday, shortDate, weekKey, weekRange } from "./period";
import { countsForMessageQuality, proposeLesson } from "./guardrails";
import { evaluateStageRules, thresholdsInForce } from "./rules";
import { accountsContacted, northStarSettings } from "./north-star";
import { checkCanaries } from "./canary";

type Reader = Pick<PgClient, "query">;

export interface LessonRow {
  id: string;
  week: string;
  kind: "change" | "lesson" | "rule_prompt";
  metric: string;
  n: number;
  events: number;
  baseline_n: number | null;
  baseline_events: number | null;
  period_start: string;
  period_end: string;
  verdict: EvidenceLabel;
  is_judgment: boolean;
  bucket: string | null;
  change: { field: string; from: unknown; to: unknown } | null;
  rule_key: string | null;
  status: string;
}

export interface LessonView {
  id: string;
  kind: LessonRow["kind"];
  sentence: string;
  label: string;
  verdict: EvidenceLabel;
  ourEstimate: boolean;
  status: string;
  n: number;
  events: number;
  mean: number;
  low90: number;
  high90: number;
  suggestion: string | null;
  ruleKey: string | null;
}

export interface LastWeekCard {
  visible: boolean;
  week: string;
  change: LessonView | null;
  lessons: LessonView[];
  rulePrompts: LessonView[];
  plan: string;
  complaints: string;
}

const METRIC_WORDS: Record<string, { what: string; unit: string }> = {
  meetings_per_100: { what: "meetings", unit: "accounts" },
  positive_reply: { what: "positive replies", unit: "contacts" },
  commitment: { what: "commitments", unit: "meetings held" },
  held_to_qualified: { what: "qualified", unit: "meetings held" },
  qualified_to_won: { what: "won", unit: "qualified opportunities" },
};

const RULE_MESSAGES: Record<string, string> = {
  pre_seed_kill: "Kill or rewrite the hypothesis",
  pre_seed_reframe: "Keep, reframe or kill the hypothesis",
  pre_seed_keep: "Keep, and ask for the next commitment",
  pre_seed_stop_interviews: "Stop interviewing; write it up",
  seed_low_meetings: "Change segment or angle, not wording",
  seed_shift_segment: "Shift volume to the best segment, within your caps",
  seed_tighten_icp: "Tighten the ICP",
  seed_fix_narrative: "Fix narrative and proof",
  a_coverage_short: "Pull from the watch list, not more sends",
  a_tighten_icp: "Tighten the ICP",
  fix_sending_first: "Fix sending health first",
};

export const RULE_CHOICES: Record<string, string[]> = {
  pre_seed_kill: ["Kill", "Rewrite"],
  pre_seed_reframe: ["Keep", "Reframe", "Kill"],
  seed_low_meetings: ["Change segment", "Change angle"],
  seed_shift_segment: ["Shift", "Not now"],
  seed_tighten_icp: ["Tighten", "Not now"],
  a_tighten_icp: ["Tighten", "Not now"],
};

/** A word or short token from a structured field; anything else is dropped (LG-3). */
function token(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v === "string" && /^[A-Za-z0-9 _.-]{1,40}$/.test(v)) return v.replace(/_/g, " ");
  return null;
}

function view(row: LessonRow, locale: string, tz: string): LessonView {
  const words = METRIC_WORDS[row.metric] ?? { what: row.metric.replace(/_/g, " "), unit: "accounts" };
  const s = posteriorSummary({ trials: row.n, events: row.events, locale });
  const period = `${shortDate(Date.parse(row.period_start), tz, locale)} to ${shortDate(Date.parse(row.period_end) - 1, tz, locale)}`;
  const nf = new Intl.NumberFormat(locale);
  let sentence: string;
  if (row.kind === "rule_prompt") {
    sentence = `${RULE_MESSAGES[row.rule_key ?? ""] ?? "Check this week's numbers"}: ${countOf(row.events, row.n, locale)} ${words.unit} had ${words.what} (${period}).`;
  } else {
    // LEARNING §4: "3 meetings from 60 accounts vs 1 from 58 before (Nov 30 to Dec 6)."
    const base =
      row.baseline_n != null && row.baseline_events != null
        ? ` vs ${nf.format(row.baseline_events)} from ${nf.format(row.baseline_n)} before`
        : "";
    sentence = `${nf.format(row.events)} ${words.what} from ${nf.format(row.n)} ${words.unit}${base} (${period}).`;
  }
  let suggestion: string | null = null;
  if (row.change) {
    const f = token(row.change.field);
    const from = token(row.change.from);
    const to = token(row.change.to);
    if (f && to) suggestion = from ? `Change ${f} from ${from} to ${to}` : `Set ${f} to ${to}`;
  }
  return {
    id: row.id,
    kind: row.kind,
    sentence,
    label: row.kind === "rule_prompt" ? "" : LABEL_WORDS[row.verdict],
    verdict: row.verdict,
    ourEstimate: row.is_judgment,
    status: row.status,
    n: row.n,
    events: row.events,
    mean: s.mean,
    low90: s.low90,
    high90: s.high90,
    suggestion,
    ruleKey: row.rule_key,
  };
}

const LESSON_COLS = `id, week, kind, metric, n, events, baseline_n, baseline_events,
  period_start::text as period_start, period_end::text as period_end, verdict, is_judgment, bucket, change, rule_key, status`;

async function lessonRows(db: Reader, ws: string, where: string, params: unknown[] = []): Promise<LessonRow[]> {
  const r = await db.query<LessonRow>(`select ${LESSON_COLS} from lessons where workspace_id = $1 and ${where} order by created_at desc, id`, [ws, ...params]);
  return r.rows.map((x) => ({ ...x, n: Number(x.n), events: Number(x.events) }));
}

/** Friday to Monday the card shows; `force` shows it any day (e2e fixture). */
export async function lastWeekCard(
  db: Reader,
  ws: string,
  opts: { nowMs: number; tz: string; locale?: string; force?: boolean },
): Promise<LastWeekCard> {
  const locale = opts.locale ?? "en-US";
  const dow = localWeekday(opts.nowMs, opts.tz);
  const visible = opts.force === true || dow >= 5 || dow === 1;
  const week = dow >= 5 ? weekKey(opts.nowMs, opts.tz) : previousWeekKey(weekKey(opts.nowMs, opts.tz), opts.tz);
  const changes = await lessonRows(db, ws, "kind = 'change' and status in ('canary','kept','undone','rolled_back')");
  const proposed = await lessonRows(db, ws, "kind in ('change','lesson') and status = 'proposed'");
  const prompts = await lessonRows(db, ws, "kind = 'rule_prompt' and status in ('proposed','acted')");
  const change = changes[0] ? view(changes[0], locale, opts.tz) : null;
  const lessons = proposed.slice(0, 3).map((r) => view(r, locale, opts.tz));
  const rulePrompts = prompts.slice(0, 3).map((r) => view(r, locale, opts.tz));
  const { target } = await northStarSettings(db, ws);
  const trying = (await lessonRows(db, ws, "status = 'canary'")).length;
  const open = prompts.filter((p) => p.status === "proposed").length;
  const nf = new Intl.NumberFormat(locale);
  const plan =
    `This week: ${target != null ? `aim for ${nf.format(target)} qualified meetings` : "keep your daily review"}; ` +
    `${nf.format(trying)} ${trying === 1 ? "change" : "changes"} being tried at a small share; ` +
    `${nf.format(open)} ${open === 1 ? "decision" : "decisions"} waiting for you. Accepting this plan never approves a send.`;
  return { visible, week, change, lessons, rulePrompts, plan, complaints: "Complaints: no data yet" };
}

export interface WeeklyEmail {
  to: string[];
  subject: string;
  text: string;
}

const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

/** The weekly email for the signed-in founder only, from structured fields only (D116, LG-3). */
export async function composeWeeklyEmail(
  db: Reader,
  ws: string,
  opts: { founderEmail: string; nowMs: number; tz: string; locale?: string },
): Promise<WeeklyEmail> {
  if (!opts.founderEmail || !EMAIL_RE.test(opts.founderEmail)) throw new Error("the weekly email needs the signed-in founder's address");
  const locale = opts.locale ?? "en-US";
  const card = await lastWeekCard(db, ws, { nowMs: opts.nowMs, tz: opts.tz, locale, force: true });
  const lines: string[] = ["Did last week's change work?"];
  if (card.change) {
    lines.push(`${card.change.sentence} ${card.change.label}.${card.change.suggestion ? ` (${card.change.suggestion})` : ""}`);
    lines.push("Open the app to Keep or Undo it.");
  } else {
    lines.push("No change was tried last week.");
  }
  lines.push("", "Lessons");
  if (card.lessons.length === 0) lines.push("Too early to tell: nothing new this week.");
  for (const l of card.lessons) {
    lines.push(
      `- ${l.sentence} ${l.label}${l.ourEstimate ? " (our estimate)" : ""} (${countOf(l.events, l.n, locale)}).${l.suggestion ? ` Suggest: ${l.suggestion}.` : ""}`,
    );
  }
  if (card.rulePrompts.length) {
    lines.push("", "Decisions");
    for (const p of card.rulePrompts) lines.push(`- ${p.sentence} Threshold: ${p.ourEstimate ? "our estimate" : "your setting"}.`);
  }
  lines.push("", card.plan, card.complaints, "", "Sent to you only, from your own Gmail, while the app was open.");
  return { to: [opts.founderEmail], subject: `Your week in outreach (${card.week})`, text: lines.join("\n") };
}

async function claimWeek(db: Db, ws: string, week: string, job: "lessons" | "email"): Promise<boolean> {
  const r = await db.writeOnce(`learning.week:${ws}:${week}:${job}`, async (tx) => {
    const ins = await tx.query("insert into learning_weeks (workspace_id, week, job) values ($1, $2, $3) on conflict do nothing returning week", [ws, week, job]);
    return ins.rows.length > 0;
  });
  return r.applied && r.result === true;
}

/** Hands the weekly email to the founder-only channel once per week; only while the app is open. */
export async function sendWeeklyEmail(
  db: Db,
  ws: string,
  opts: { founderEmail: string; nowMs: number; tz: string; locale?: string },
): Promise<{ sent: boolean }> {
  const mail = await composeWeeklyEmail(db, ws, opts);
  const week = weekKey(opts.nowMs, opts.tz);
  if (!(await claimWeek(db, ws, week, "email"))) return { sent: false };
  try {
    await provider("notify-founder").notify(ws, { kind: "weekly", title: mail.subject, body: mail.text, link: "/", safety: false });
    return { sent: true };
  } catch {
    return { sent: false };
  }
}

// ---------- the weekly job ----------
function eventMs(e: StoredEvent): number {
  return Date.parse(e.occurredAt);
}

/** Per-variant comparison inside a period: the best arm against the rest (unit: account). */
function variantLesson(events: readonly StoredEvent[]): { best: string; n: number; ev: number; bn: number; bev: number; p: number } | null {
  const contacted = new Map<string, Set<string>>();
  const won = new Map<string, Set<string>>();
  for (const e of events) {
    if (!e.variant || !e.accountId) continue;
    if (e.type === "approve") (contacted.get(e.variant) ?? contacted.set(e.variant, new Set()).get(e.variant)!).add(e.accountId);
    if (countsForMessageQuality(e)) (won.get(e.variant) ?? won.set(e.variant, new Set()).get(e.variant)!).add(e.accountId);
  }
  const arms = [...contacted.entries()].map(([v, s]) => ({ v, n: s.size, ev: [...(won.get(v) ?? [])].filter((a) => s.has(a)).length }));
  if (arms.length < 2) return null;
  arms.sort((a, b) => b.ev / Math.max(1, b.n) - a.ev / Math.max(1, a.n));
  const [top, ...rest] = arms;
  const bn = rest.reduce((s, a) => s + a.n, 0);
  const bev = rest.reduce((s, a) => s + a.ev, 0);
  return { best: top.v, n: top.n, ev: top.ev, bn, bev, p: probBetter({ trials: bn, events: bev }, { trials: top.n, events: top.ev }) };
}

/**
 * Runs once per week (keyed by the week that ended Friday): canary check, lessons and rule
 * prompts. Two tabs or a reopen never write the week twice.
 */
export async function runWeeklyLearning(
  db: Db,
  ws: string,
  opts: { nowMs: number; tz: string; stage: CompanyStage; deliverabilityClean?: boolean | null },
): Promise<{ ran: boolean; week: string }> {
  const dow = localWeekday(opts.nowMs, opts.tz);
  const week = dow >= 5 ? weekKey(opts.nowMs, opts.tz) : previousWeekKey(weekKey(opts.nowMs, opts.tz), opts.tz);
  if (!(await claimWeek(db, ws, week, "lessons"))) return { ran: false, week };
  const range = weekRange(week, opts.tz);
  let all: StoredEvent[] = [];
  try {
    all = await provider("events-append").list(ws);
  } catch {
    all = [];
  }
  const inWeek = all.filter((e) => inRange(eventMs(e), range));

  await checkCanaries(db, ws, {
    healthOf: async (c) => canaryHealth(all, c.changeId),
  });

  const periodStart = weekIsoOf(range.startMs);
  const periodEnd = weekIsoOf(range.endMs);
  const cmp = variantLesson(inWeek);
  if (cmp) {
    const label = lessonLabel({ probBetter: cmp.p, perArmMin: Math.min(cmp.n, cmp.bn), preRegistered: false, replicated: false });
    if (label !== "too_early") {
      await proposeLesson(db, ws, {
        week,
        kind: "lesson",
        statement: "",
        metric: "positive_reply",
        n: cmp.n,
        events: cmp.ev,
        baselineN: cmp.bn,
        baselineEvents: cmp.bev,
        periodStart,
        periodEnd,
        evidence: { probBetter: cmp.p, perArmMin: Math.min(cmp.n, cmp.bn), preRegistered: false, replicated: false },
        isJudgment: false,
        bucket: "skeleton",
        change: { field: "skeleton_weight", from: "even", to: cmp.best, volumeDelta: 0 },
        proposedBy: "agent:learning",
        sources: [...new Set(inWeek.map((e) => String(e.data.source ?? "app")))],
      });
    }
  }

  const contacted = await accountsContacted(db, ws);
  const q = all.filter((e) => countsForMessageQuality(e));
  const accountsOf = (pred: (e: StoredEvent) => boolean) => new Set(all.filter(pred).map((e) => e.accountId ?? "")).size;
  const metrics = {
    accountsContacted: contacted,
    positiveReplies: new Set(q.filter((e) => e.type === "reply").map((e) => e.accountId)).size,
    replies: accountsOf((e) => e.type === "reply" && e.data.human === true),
    meetingsHeld: accountsOf((e) => e.type === "meeting" && e.data.status === "held"),
    commitmentsRung2: accountsOf((e) => e.type === "commitment" && Number(e.data.rung ?? 0) >= 2),
    interviewsNoNewNeedInARow: 0,
    qualified: accountsOf((e) => e.type === "qualified"),
    won: accountsOf((e) => e.type === "won"),
    opps: accountsOf((e) => e.type === "qualified"),
    stage1: accountsOf((e) => e.type === "qualified"),
    coverageShortWeeks: 0,
  };
  const thresholds = await thresholdsInForce(db, ws, opts.stage, range.startMs);
  const prompts = evaluateStageRules({ stage: opts.stage, metrics, thresholds, deliverabilityClean: opts.deliverabilityClean ?? null });
  for (const p of prompts) {
    await proposeLesson(db, ws, {
      week,
      kind: "rule_prompt",
      statement: "",
      metric: opts.stage === "pre_seed" ? "positive_reply" : "meetings_per_100",
      n: contacted,
      events: Math.min(contacted, opts.stage === "pre_seed" ? metrics.positiveReplies : metrics.meetingsHeld),
      periodStart,
      periodEnd,
      evidence: null,
      isJudgment: p.source === "our estimate",
      bucket: null,
      change: null,
      ruleKey: p.fixSendingFirst ? "fix_sending_first" : p.ruleKey,
      proposedBy: "agent:rules",
    });
  }
  return { ran: true, week };
}

/** LG-5 health of a running change from the events tagged with it (data.change_id). */
export function canaryHealth(events: readonly StoredEvent[], changeId: string) {
  const mine = events.filter((e) => e.data.change_id === changeId);
  const others = events.filter((e) => e.data.change_id !== changeId);
  const people = new Set(mine.filter((e) => e.type === "approve").map((e) => e.personId ?? e.accountId ?? e.id)).size;
  const rate = (n: number) => (people >= 20 ? n / people : null);
  const bounces = mine.filter((e) => e.type === "deliverability" && e.data.kind === "bounce").length;
  const complaints = mine.filter((e) => e.type === "deliverability" && e.data.kind === "complaint").length;
  const rejects = (xs: readonly StoredEvent[]) => {
    const a = xs.filter((e) => e.type === "approve").length;
    const s = xs.filter((e) => e.type === "skip").length;
    return a + s >= 20 ? s / (a + s) : null;
  };
  const rMine = rejects(mine);
  const rOthers = rejects(others);
  const quality = (xs: readonly StoredEvent[]) => ({
    trials: new Set(xs.filter((e) => e.type === "approve").map((e) => e.accountId)).size,
    events: new Set(xs.filter((e) => countsForMessageQuality(e)).map((e) => e.accountId)).size,
  });
  const qm = quality(mine);
  const qo = quality(others);
  return {
    sends: people,
    bounceRate: rate(bounces),
    complaintRate: rate(complaints),
    ownerRejectRateDelta: rMine !== null && rOthers !== null ? rMine - rOthers : null,
    probWorse: qm.trials >= 20 && qo.trials >= 20 ? probBetter({ trials: qm.trials, events: Math.min(qm.events, qm.trials) }, { trials: qo.trials, events: Math.min(qo.events, qo.trials) }) : null,
  };
}
