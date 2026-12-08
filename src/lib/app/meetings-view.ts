/**
 * The Meetings page's data (BP-17, SCREENS_SPEC §5): this week's and next week's meetings as
 * company cards grouped by day, the prep alerts due now, and kit building for upcoming meetings
 * (the meeting_kit jobs BP-16 queues on booking run here while the app is open).
 */
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { CallModelDeps, CallModelRequest } from "@/lib/ai/client";
import type { ModelResult } from "@/lib/ai/types";
import type { Quarantine } from "@/lib/contracts/qx";
import type { SearchResult } from "@/lib/contracts/research";
import type { CompanyStage } from "@/lib/contracts/stage-config";
import { meetingTimes } from "@/lib/booking/time";
import { buildKit } from "@/lib/meetings/kit";
import { meetingKitStage } from "@/lib/meetings/kit-stages";

export interface MeetingsDeps {
  model: (req: CallModelRequest) => Promise<ModelResult>;
  /** BP-27 Ask the kit: the raw client deps on the founder's key (askKit adds the budget and run log). */
  askAi?: CallModelDeps;
  qx: Quarantine;
  search: ((query: string) => Promise<SearchResult>) | null;
}

export interface MeetingCard {
  meetingId: string;
  accountId: string | null;
  company: string;
  person: string | null;
  day: string;
  when: string;
  attendeeWhen: string | null;
  startsAtMs: number;
  status: string;
  past: boolean;
  hasKit: boolean;
  outcomeConfirmed: boolean;
}

export interface MeetingsView {
  companyStage: CompanyStage | null;
  days: Array<{ day: string; cards: MeetingCard[] }>;
}

const DAY_MS = 86_400_000;
/** Kits are built ahead for meetings starting within the next 7 days. */
export const KIT_AHEAD_MS = 7 * DAY_MS;

export async function loadMeetingsView(db: Db, ws: string, o: { nowMs: number; zone: string }): Promise<MeetingsView> {
  const st = await db.query<{ current_stage: CompanyStage | null }>("select current_stage from workspaces where id = $1", [ws]);
  const r = await db.query<{
    id: string; account_id: string | null; company: string | null; person: string | null; invitee_email: string | null;
    starts_ms: number; attendee_tz: string | null; status: string; has_kit: boolean;
  }>(
    `select m.id, m.account_id, a.name as company, p.name as person, m.invitee_email, (extract(epoch from m.starts_at) * 1000)::bigint as starts_ms,
            m.attendee_tz, m.status, exists (select 1 from meeting_kits k where k.meeting_id = m.id) as has_kit
       from meetings m left join accounts a on a.id = m.account_id left join people p on p.id = m.person_id
      where m.workspace_id = $1 and m.status <> 'cancelled'
        and m.starts_at >= to_timestamp($2::double precision / 1000) and m.starts_at < to_timestamp($3::double precision / 1000)
      order by m.starts_at, m.id`,
    [ws, o.nowMs - 7 * DAY_MS, o.nowMs + 14 * DAY_MS],
  );
  const days: MeetingsView["days"] = [];
  for (const m of r.rows) {
    const startsAtMs = Number(m.starts_ms);
    const t = meetingTimes({ startsAtMs, attendeeZone: m.attendee_tz, founderZone: o.zone });
    const day = t.founder.split(",")[0];
    const card: MeetingCard = {
      meetingId: m.id,
      accountId: m.account_id,
      company: m.company ?? m.invitee_email ?? "Unmatched meeting",
      person: m.person,
      day,
      when: t.founder,
      attendeeWhen: t.attendee,
      startsAtMs,
      status: m.status,
      past: startsAtMs <= o.nowMs,
      hasKit: m.has_kit,
      outcomeConfirmed: m.status === "outcome_confirmed",
    };
    const last = days[days.length - 1];
    if (last && last.day === day) last.cards.push(card);
    else days.push({ day, cards: [card] });
  }
  return { companyStage: st.rows[0]?.current_stage ?? null, days };
}

/** Builds a kit (at the meeting's kit stage) for each upcoming meeting in the next 7 days that has none yet. */
const kitsInFlight = new Map<string, Promise<number>>();

/** Builds missing kits once at a time per workspace: a second caller (re-render, tick) shares the run (D522). */
export function ensureKits(db: Db, ctx: ActionContext, deps: MeetingsDeps, nowMs: number): Promise<number> {
  const running = kitsInFlight.get(ctx.ws);
  if (running) return running;
  const run = ensureKitsOnce(db, ctx, deps, nowMs).finally(() => kitsInFlight.delete(ctx.ws));
  kitsInFlight.set(ctx.ws, run);
  return run;
}

async function ensureKitsOnce(db: Db, ctx: ActionContext, deps: MeetingsDeps, nowMs: number): Promise<number> {
  const due = await db.query<{ id: string }>(
    `select m.id from meetings m
      where m.workspace_id = $1 and m.status in ('booked','rescheduled')
        and m.starts_at > to_timestamp($2::double precision / 1000) and m.starts_at <= to_timestamp($3::double precision / 1000)
        and not exists (select 1 from meeting_kits k where k.meeting_id = m.id)
      order by m.starts_at limit 5`,
    [ctx.ws, nowMs, nowMs + KIT_AHEAD_MS],
  );
  let built = 0;
  for (const m of due.rows) {
    // BP-27 (D601): the founder's pick, else the stage after the last confirmed outcome.
    const kind = await meetingKitStage(db, ctx.ws, m.id);
    const r = await buildKit(db, ctx, { meetingId: m.id, kind, onlyIfMissing: true, model: deps.model, search: deps.search, nowMs });
    if (r.ok) built++;
  }
  // BP-16 queues a meeting_kit job on each booking; the kit now exists, so close those jobs.
  if (due.rows.length)
    await db.writeInfra(`meeting_kit.jobs:${ctx.ws}:${nowMs}`, (tx) =>
      tx.query(
        `update jobs set status = 'done' where workspace_id = $1 and kind = 'meeting_kit' and status in ('queued','retrying')
           and exists (select 1 from meeting_kits k where k.meeting_id::text = jobs.payload->>'meetingId')`,
        [ctx.ws],
      ),
    );
  return built;
}

/**
 * The real dependencies on the founder's own Claude key: agent 11 and agent 17 through the budgeted
 * client (BP-03d reservation, job kind meeting_kit), BP-03c's QX for notes, BP-03b's research
 * client for the one fresh research call. No key yet: null (the page says to add one).
 */
export async function createMeetingsDeps(
  db: Db,
  ws: string,
  keyStore: { has(): Promise<boolean>; get(): Promise<string | null> } | null,
  o: { nowMs: () => number; zone: string },
): Promise<MeetingsDeps | null> {
  if (!keyStore || !(await keyStore.has())) return null;
  const [{ anthropicTransport }, { createResearchClient, ledgerCostDeps }, { createQuarantine }, { callModelWithBudget }] = await Promise.all([
    import("@/lib/ai/transport"),
    import("@/lib/research/client"),
    import("@/lib/compliance/qx"),
    import("@/lib/cost/guarded"),
  ]);
  const transport = anthropicTransport(() => keyStore.get());
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const cost = ledgerCostDeps(db, ws, { nowMs: o.nowMs, zone: o.zone });
  const research = createResearchClient({ db, ws, transport, nowMs: o.nowMs, sleep, ...cost });
  return {
    model: (req) => callModelWithBudget(req, { db, ws, kind: "meeting_kit", zone: o.zone, transport, nowMs: o.nowMs, sleep }),
    qx: createQuarantine({ db, ws, transport, nowMs: o.nowMs, sleep, reserve: (usd) => cost.reserve(usd, { kind: "web_fetch", calls: 1 }), settle: cost.settle }),
    search: (q) => research.search(q, { maxUses: 1 }),
    askAi: { transport, nowMs: o.nowMs, sleep },
  };
}
