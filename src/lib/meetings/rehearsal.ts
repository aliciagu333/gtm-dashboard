/**
 * Rehearsal mode (BP-30, F-S6-13, D632, Tier 2). The founder practises a meeting in text against an
 * AI buyer built only from the meeting kit (BP-17), the confirmed objection log (BP-27) and the kit
 * stage. Each buyer turn and the final feedback is one model call under BP-03d's reservation; a
 * session has at most 20 founder turns. Every feedback point must cite a kit item id: code drops
 * the rest. A rehearsal never sends, drafts or changes an account.
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext } from "@/lib/db/action";
import { reserve, settle } from "@/lib/cost/reservation";
import { worstCaseCallUsd } from "@/lib/cost/estimate";
import { modelForTier } from "@/lib/ai/registry";
import type { MeetingAgents } from "./recording";

export const MAX_FOUNDER_TURNS = 20;
export const THIN_HISTORY_NOTICE = "built from the kit only; no past calls yet";
export const NO_FEEDBACK_MESSAGE = "No feedback to give yet";
const ROLES = ["owner", "admin", "member"] as const;

export interface KitItem {
  id: string;
  section: string;
  text: string;
}

const tableExists = async (db: Pick<Db, "query">, t: string) =>
  (await db.query<{ ok: boolean }>("select to_regclass($1) is not null as ok", [`public.${t}`])).rows[0]?.ok === true;

/** The latest kit for the meeting, flattened to items that carry an id. */
export async function kitFor(db: Pick<Db, "query">, ws: string, meetingId: string): Promise<{ version: number; stage: string; items: KitItem[] } | null> {
  if (!(await tableExists(db, "meeting_kits"))) return null;
  type RawItem = { id?: unknown; text?: unknown };
  const r = await db.query<{ v: number; stage: string; content: { sections?: Record<string, RawItem[]> | Array<{ key?: unknown; items?: RawItem[] }> } }>(
    "select kit_version as v, stage, content from meeting_kits where workspace_id = $1 and meeting_id::text = $2 order by kit_version desc limit 1",
    [ws, meetingId],
  );
  const k = r.rows[0];
  if (!k) return null;
  const items: KitItem[] = [];
  const raw = k.content?.sections ?? {};
  // BP-17 stores sections as a list of { key, items: [{ text, refs }] } with no item ids: each item's
  // id is then its section key and place ("pains.0"), stable for one kit version.
  const sections: Array<[string, RawItem[]]> = Array.isArray(raw)
    ? raw.filter((s) => typeof s?.key === "string").map((s) => [s.key as string, (Array.isArray(s.items) ? s.items : []).map((it, i) => ({ ...it, id: typeof it?.id === "string" ? it.id : `${String(s.key)}.${i}` }))])
    : Object.entries(raw);
  for (const [section, list] of sections) {
    for (const it of Array.isArray(list) ? list : []) {
      if (typeof it?.id === "string" && typeof it?.text === "string") items.push({ id: it.id, section, text: it.text.slice(0, 400) });
    }
  }
  return { version: Number(k.v), stage: k.stage, items };
}

async function confirmedObjections(db: Pick<Db, "query">, ws: string, accountId: string): Promise<string[]> {
  if (!(await tableExists(db, "objections"))) return [];
  try {
    const r = await db.query<{ t: string }>("select text as t from objections where workspace_id = $1 and account_id = $2 and confirmed_at is not null limit 20", [ws, accountId]);
    return r.rows.map((x) => x.t);
  } catch {
    return [];
  }
}

const callUsd = (chars: number) =>
  Math.round(worstCaseCallUsd({ model: modelForTier("mid").id, inputTokens: Math.ceil(chars / 3) + 500, maxTokens: 1_024 }) * 1e6) / 1e6;

async function budgeted<T>(db: Db, ctx: ActionContext, input: unknown, nowMs: number, call: () => Promise<T>): Promise<{ ok: true; out: T } | { ok: false; message: string }> {
  const usd = callUsd(JSON.stringify(input).length);
  const held = await reserve(db, { ws: ctx.ws, kind: "research", usd, nowMs, zone: "UTC" });
  if (!held.ok) return { ok: false, message: held.message };
  try {
    return { ok: true, out: await call() };
  } finally {
    await settle(db, held.ledgerId, usd);
  }
}

async function sessionOf(db: Pick<Db, "query">, ws: string, sessionId: string) {
  return (
    await db.query<{ id: string; meeting_id: string; account_id: string; finished: boolean }>(
      "select id, meeting_id::text, account_id::text, finished_at is not null as finished from rehearsal_sessions where workspace_id = $1 and id::text = $2",
      [ws, sessionId],
    )
  ).rows[0] ?? null;
}

export async function startRehearsal(
  db: Db,
  ctx: ActionContext,
  a: { meetingId: string; nowMs: number },
  _deps: { agents: MeetingAgents },
): Promise<{ ok: boolean; sessionId: string; notice?: string; message?: string }> {
  const m = (await db.query<{ account_id: string | null }>("select account_id::text from meetings where workspace_id = $1 and id::text = $2", [ctx.ws, a.meetingId])).rows[0];
  if (!m?.account_id) return { ok: false, sessionId: "", message: "That meeting was not found." };
  const kit = await kitFor(db, ctx.ws, a.meetingId);
  if (!kit || kit.items.length === 0) return { ok: false, sessionId: "", message: "This meeting has no kit yet, so there is nothing to practise from." };
  const thin = (await confirmedObjections(db, ctx.ws, m.account_id)).length === 0;
  const r = await runAction(db, ctx, {
    name: "rehearsal.start",
    idempotencyId: `rehearsal.start:${a.meetingId}:${a.nowMs}`,
    allowRoles: [...ROLES],
    subject: a.meetingId,
    run: async (tx) =>
      (
        await tx.query<{ id: string }>(
          "insert into rehearsal_sessions (workspace_id, account_id, meeting_id, kit_version, started_at) values ($1, $2, $3, $4, to_timestamp($5 / 1000.0)) returning id",
          [ctx.ws, m.account_id, a.meetingId, kit.version, a.nowMs],
        )
      ).rows[0].id,
  });
  if (!r.ok || !r.data) return { ok: false, sessionId: "", message: r.ok ? "That didn't start. Try again." : r.message };
  return { ok: true, sessionId: r.data, notice: thin ? THIN_HISTORY_NOTICE : undefined };
}

export async function rehearsalTurn(
  db: Db,
  ctx: ActionContext,
  a: { sessionId: string; text: string; nowMs: number },
  deps: { agents: MeetingAgents },
): Promise<{ ok: boolean; code?: "turn_cap" | "over_cap" | "not_found" | "invalid"; reply?: string; kitItemId?: string; message?: string }> {
  const s = await sessionOf(db, ctx.ws, a.sessionId);
  if (!s || s.finished) return { ok: false, code: "not_found", message: "That practice session has ended." };
  const text = (a.text ?? "").trim().slice(0, 4000);
  if (!text) return { ok: false, code: "invalid", message: "Type what you would say." };
  const n = Number((await db.query<{ n: number }>("select count(*)::int as n from rehearsal_turns where session_id = $1 and speaker = 'founder'", [s.id])).rows[0].n);
  if (n >= MAX_FOUNDER_TURNS) return { ok: false, code: "turn_cap", message: `A practice session has up to ${MAX_FOUNDER_TURNS} turns. Finish it to see feedback.` };
  const kit = await kitFor(db, ctx.ws, s.meeting_id);
  const history = (await db.query<{ speaker: string; text: string }>("select speaker, text from rehearsal_turns where session_id = $1 order by created_at, id", [s.id])).rows;
  const input = { stage: kit?.stage ?? null, kit: kit?.items ?? [], objections: await confirmedObjections(db, ctx.ws, s.account_id), history, founder: text };
  const called = await budgeted(db, ctx, input, a.nowMs, () => deps.agents.call("rehearsal_buyer", input));
  if (!called.ok) return { ok: false, code: "over_cap", message: called.message };
  const out = called.out as { reply?: unknown; kit_item_id?: unknown };
  const reply = typeof out?.reply === "string" ? out.reply.slice(0, 2000) : "";
  const ids = new Set((kit?.items ?? []).map((i) => i.id));
  const kitItemId = typeof out?.kit_item_id === "string" && ids.has(out.kit_item_id) ? out.kit_item_id : undefined;
  const r = await runAction(db, ctx, {
    name: "rehearsal.turn",
    idempotencyId: `rehearsal.turn:${s.id}:${n + 1}`,
    allowRoles: [...ROLES],
    subject: s.id,
    run: async (tx) => {
      await tx.query("insert into rehearsal_turns (session_id, speaker, text, created_at) values ($1, 'founder', $2, to_timestamp($3 / 1000.0))", [s.id, text, a.nowMs]);
      await tx.query("insert into rehearsal_turns (session_id, speaker, text, kit_item_id, created_at) values ($1, 'buyer', $2, $3, to_timestamp($4 / 1000.0) + interval '1 millisecond')", [
        s.id,
        reply || "…",
        kitItemId ?? null,
        a.nowMs,
      ]);
      return null;
    },
  });
  if (!r.ok) return { ok: false, code: "invalid", message: r.message };
  return { ok: true, reply, kitItemId };
}

export async function finishRehearsal(
  db: Db,
  ctx: ActionContext,
  a: { sessionId: string; nowMs: number },
  deps: { agents: MeetingAgents },
): Promise<{ points: { kitItemId: string; text: string }[]; message?: string }> {
  const s = await sessionOf(db, ctx.ws, a.sessionId);
  if (!s) return { points: [], message: "That practice session was not found." };
  const kit = await kitFor(db, ctx.ws, s.meeting_id);
  const turns = (await db.query<{ speaker: string; text: string }>("select speaker, text from rehearsal_turns where session_id = $1 order by created_at, id", [s.id])).rows;
  const input = { kit: kit?.items ?? [], turns };
  const called = await budgeted(db, ctx, input, a.nowMs, () => deps.agents.call("rehearsal_feedback", input));
  const ids = new Set((kit?.items ?? []).map((i) => i.id));
  const raw = called.ok ? (called.out as { points?: unknown })?.points : [];
  // Uncited advice is dropped: every point must name an item of this kit (D632).
  const points = (Array.isArray(raw) ? raw : [])
    .filter((p): p is { kit_item_id: string; text: string } => !!p && typeof p.kit_item_id === "string" && ids.has(p.kit_item_id) && typeof p.text === "string")
    .slice(0, 10)
    .map((p) => ({ kitItemId: p.kit_item_id, text: p.text.slice(0, 400) }));
  await runAction(db, ctx, {
    name: "rehearsal.finish",
    idempotencyId: `rehearsal.finish:${s.id}`,
    allowRoles: [...ROLES],
    subject: s.id,
    run: async (tx) => {
      await tx.query("update rehearsal_sessions set finished_at = to_timestamp($2 / 1000.0) where id = $1 and finished_at is null", [s.id, a.nowMs]);
      return null;
    },
  });
  if (!called.ok) return { points: [], message: called.message };
  return points.length ? { points } : { points: [], message: NO_FEEDBACK_MESSAGE };
}
