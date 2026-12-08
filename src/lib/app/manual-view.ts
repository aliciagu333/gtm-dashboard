/**
 * Today's manual path and region questions (client-only, BP-11; F-S4-01, F-S4-09, GC-D7, GC-F3).
 * Loaded with import() after the browser database opens, so the storage code stays out of the
 * first-load bundle (UI-92). Every change goes through BP-11's actions (the action wrapper):
 * copyEmail, markSent, theyReplied, answerReplyCheck and setRegionForPerson.
 *
 * What Today shows: emails to copy (to_paste / pasted), emails marked sent today with
 * "They replied", the daily "Any replies to these?" check for earlier ones, today's count
 * against the daily cap, and "Where is {name}?" for each recipient whose region is unknown
 * (never guessed, D108).
 */
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { now as clockNow, nowMs } from "@/lib/clock";

export interface ManualItem {
  stepId: string;
  personName: string;
  personEmail: string | null;
  company: string;
  subject: string;
  status: "to_paste" | "pasted" | "marked_sent";
  sentAtMs: number | null;
  /** The pasted reply, once "They replied" stored one. */
  replyText: string | null;
}

export interface RegionQuestion {
  personId: string;
  name: string;
}

export interface ManualView {
  /** The workspace chose "Copy and send yourself". */
  manual: boolean;
  items: ManualItem[];
  /** "Any replies to these?" is open: Copy waits, with this reason. */
  checkOpen: boolean;
  checkReason: string;
  /** Emails marked sent before today that the open check asks about. */
  checkItems: ManualItem[];
  /** BP-13 (MANUAL.check): one open "Did anyone reply or ask you to stop?" question per item sent by hand. */
  replyChecks: ReplyCheckItem[];
  sentToday: number;
  cap: number;
  regions: RegionQuestion[];
}

export interface ReplyCheckItem {
  checkId: string;
  personName: string;
  company: string;
  subject: string;
}

export type Outcome<T> = { ok: true; data: T } | { ok: false; message: string };

export interface ManualApi {
  load(): Promise<ManualView>;
  copy(stepId: string): Promise<Outcome<{ subject: string; text: string }>>;
  /** Writes the text to the clipboard; rejects when the browser blocks it. */
  writeClipboard(text: Promise<string>): Promise<void>;
  markSent(stepId: string): Promise<Outcome<{ sentAtMs: number }>>;
  replied(stepId: string, text: string): Promise<Outcome<null>>;
  answerCheck(): Promise<Outcome<null>>;
  /** BP-13 (MANUAL.check): "No", or "Yes, paste it" with their reply; optedOut when the reply suppressed them. */
  answerItem(checkId: string, answer: "none_yet" | "replied", text?: string): Promise<Outcome<{ optedOut: boolean; name: string }>>;
  setRegion(personId: string, region: "us" | "uk" | "eu" | "ca" | "other"): Promise<Outcome<null>>;
}

const DEFAULT_CAP = 10; // the ramp starts at 10 a day (CLAUDE.md fixed rules); BP-12a owns the cap

/** Midnight today in the founder's own time zone. */
function startOfLocalDayMs(): number {
  const d = clockNow();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

type Row = {
  step_id: string;
  person_name: string | null;
  person_email: string | null;
  company: string | null;
  subject: string | null;
  status: ManualItem["status"];
  sent_ms: number | null;
  reply_text: string | null;
};

const toItem = (r: Row): ManualItem => ({
  stepId: r.step_id,
  personName: r.person_name ?? "Someone",
  personEmail: r.person_email,
  company: r.company ?? "",
  subject: r.subject ?? "",
  status: r.status,
  sentAtMs: r.sent_ms === null ? null : Number(r.sent_ms),
  replyText: r.reply_text,
});

async function tableExists(db: Db, name: string): Promise<boolean> {
  const r = await db.query<{ t: string | null }>("select to_regclass($1)::text as t", [`public.${name}`]);
  return !!r.rows[0]?.t;
}

async function readView(db: Db, ws: string, now: number): Promise<ManualView> {
  const empty: ManualView = { manual: false, items: [], checkOpen: false, checkReason: "", checkItems: [], replyChecks: [], sentToday: 0, cap: DEFAULT_CAP, regions: [] };
  // BP-07's sequence tables arrive with that prompt; until then there is nothing to show.
  if (!(await tableExists(db, "sequence_steps"))) return empty;
  const [{ readSendMode }, manual] = await Promise.all([import("@/lib/setup/inbox"), import("@/lib/manual/actions")]);
  const mode = await readSendMode(db, ws);
  const dayStart = startOfLocalDayMs();
  const rows = (
    await db.query<Row>(
      `select st.id as step_id, p.name as person_name, p.email as person_email, a.name as company, mb.subject, st.status,
              (extract(epoch from st.sent_at) * 1000)::float8 as sent_ms,
              (select b.body_text from replies r join reply_bodies b on b.reply_id = r.id
                where r.workspace_id = st.workspace_id and r.step_id = st.id and r.source = 'manual'
                order by r.received_at desc limit 1) as reply_text
         from sequence_steps st
         join sequences s on s.id = st.sequence_id
         join accounts a on a.id = s.account_id
         left join people p on p.id = st.person_id
         left join lateral (select subject from message_bodies m where m.step_id = st.id
                            order by m.version desc, m.created_at desc limit 1) mb on true
        where st.workspace_id = $1 and st.channel = 'email' and st.status in ('to_paste', 'pasted', 'marked_sent')
        order by st.sent_at nulls first, a.name, st.step_no`,
      [ws],
    )
  ).rows.map(toItem);
  const checkOpen = mode === "manual" ? await manual.replyCheckOpen(db, { ws, nowMs: now }) : false;
  const isToday = (i: ManualItem) => i.status !== "marked_sent" || i.sentAtMs === null || i.sentAtMs >= dayStart;
  const items = rows.filter(isToday);
  const checkItems = checkOpen ? rows.filter((i) => !isToday(i) && i.replyText === null) : [];
  const replyChecks = (
    await db.query<{ id: string; person_name: string | null; company: string | null; subject: string | null }>(
      `select rc.id, p.name as person_name, a.name as company, mb.subject
         from reply_checks rc
         join sequence_steps st on rc.history_id = $2 || st.id::text
         join sequences s on s.id = st.sequence_id
         join accounts a on a.id = s.account_id
         left join people p on p.id = st.person_id
         left join lateral (select subject from message_bodies m where m.step_id = st.id
                            order by m.version desc, m.created_at desc limit 1) mb on true
        where rc.workspace_id = $1 and rc.kind = 'manual' and rc.answered_at is null
        order by st.sent_at, rc.id`,
      [ws, manual.MANUAL_ITEM_PREFIX],
    )
  ).rows.map((r) => ({ checkId: r.id, personName: r.person_name ?? "Someone", company: r.company ?? "", subject: r.subject ?? "" }));
  const capRow = await db.query<{ cap: number | null }>("select min(daily_cap)::int as cap from mailboxes where workspace_id = $1", [ws]);
  const regions = (
    await db.query<{ id: string; name: string }>(
      `select p.id, p.name from people p
        where p.workspace_id = $1 and p.region = 'unknown'
          and exists (select 1 from sequence_steps st where st.person_id = p.id
                       and st.status in ('ready','approved','scheduled','blocked','to_paste','pasted'))
        order by p.name limit 5`,
      [ws],
    )
  ).rows.map((r) => ({ personId: r.id, name: r.name }));
  return {
    manual: mode === "manual",
    items,
    checkOpen,
    checkReason: manual.MANUAL_MESSAGES.replyCheck,
    checkItems,
    replyChecks,
    sentToday: rows.filter((i) => i.status === "marked_sent" && i.sentAtMs !== null && i.sentAtMs >= dayStart).length,
    cap: Number(capRow.rows[0]?.cap ?? DEFAULT_CAP),
    regions,
  };
}

/**
 * Keeps the signed-in founder's address in settings_local ('founder_email'), which the manual
 * footer and other founder-own paths read when no address is passed (BP-11). Bookkeeping, not
 * a founder change: written through writeInfra, and only when it differs.
 */
export async function rememberFounderAddress(db: Db, email: string | null): Promise<void> {
  const addr = email?.trim().toLowerCase();
  if (!addr || db.readOnly) return;
  const { FOUNDER_ADDRESS_SETTING } = await import("@/lib/manual/actions");
  const cur = await db.query<{ v: unknown }>("select value as v from settings_local where name = $1", [FOUNDER_ADDRESS_SETTING]);
  if (cur.rows[0]?.v === addr) return;
  await db.writeInfra(`founder-email:${addr}:${crypto.randomUUID()}`, (tx) =>
    tx.query(
      "insert into settings_local (name, value) values ($1, $2::jsonb) on conflict (name) do update set value = excluded.value, updated_at = now()",
      [FOUNDER_ADDRESS_SETTING, JSON.stringify(addr)],
    ),
  );
}

/** Today's manual path, or null when there is nothing for it to show. */
export async function loadManualToday(
  db: Db,
  ws: string,
  o: { founderEmail: () => string | null; clipboardBlocked?: boolean },
): Promise<{ api: ManualApi; view: ManualView } | null> {
  const ctx: ActionContext = { role: "owner", ws, actorId: null };
  const idem = (label: string): string => `${label}:${crypto.randomUUID()}`;
  const manual = await import("@/lib/manual/actions");
  if (await tableExists(db, "sequence_steps")) await manual.refreshManualQueue(db, { ws, nowMs: nowMs() });
  const said = <T>(r: { ok: true; data: T | null } | { ok: false; message: string }, fallback: T): Outcome<T> =>
    r.ok ? { ok: true, data: r.data ?? fallback } : { ok: false, message: r.message };
  const api: ManualApi = {
    load: () => readView(db, ws, nowMs()),
    async copy(stepId) {
      const r = await manual.copyEmail(db, ctx, { stepId, idempotencyId: idem("copy"), nowMs: nowMs(), founderEmail: o.founderEmail() ?? undefined });
      if (!r.ok) return { ok: false, message: r.message };
      return r.data ? { ok: true, data: r.data } : { ok: false, message: manual.MANUAL_MESSAGES.notCopyable };
    },
    async writeClipboard(text) {
      if (o.clipboardBlocked) {
        await text.catch(() => undefined);
        throw new Error("clipboard blocked (test)");
      }
      const clip = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
      if (!clip) throw new Error("no clipboard");
      // A ClipboardItem with a pending blob keeps the click's user activation while the text is
      // composed (WebKit refuses a write that starts after an await).
      if (typeof ClipboardItem !== "undefined" && typeof clip.write === "function") {
        await clip.write([new ClipboardItem({ "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })) })]);
        return;
      }
      await clip.writeText(await text);
    },
    markSent: async (stepId) => said(await manual.markSent(db, ctx, { stepId, idempotencyId: idem("sent"), nowMs: nowMs() }), { sentAtMs: nowMs() }),
    replied: async (stepId, text) => {
      const r = await manual.theyReplied(db, ctx, { stepId, text, idempotencyId: idem("replied"), nowMs: nowMs() });
      return r.ok ? { ok: true, data: null } : { ok: false, message: r.message };
    },
    answerCheck: async () => {
      const r = await manual.answerReplyCheck(db, ctx, { answer: "none_yet", idempotencyId: idem("check"), nowMs: nowMs() });
      return r.ok ? { ok: true, data: null } : { ok: false, message: r.message };
    },
    answerItem: async (checkId, answer, text) => {
      const who = await db.query<{ name: string | null; email: string | null }>(
        `select p.name, p.email from reply_checks rc join sequence_steps st on rc.history_id = $2 || st.id::text
           left join people p on p.id = st.person_id where rc.id = $1`,
        [checkId, manual.MANUAL_ITEM_PREFIX],
      );
      const r =
        answer === "replied"
          ? await manual.answerReplyCheck(db, ctx, { checkId, answer, text: text ?? "", idempotencyId: idem("check"), nowMs: nowMs() })
          : await manual.answerReplyCheck(db, ctx, { checkId, answer, idempotencyId: idem("check"), nowMs: nowMs() });
      if (!r.ok) return { ok: false, message: r.message };
      const email = who.rows[0]?.email ?? null;
      const optedOut = answer === "replied" && !!email && (await (await import("@/lib/suppression/check")).isSuppressedTarget(db, { email }));
      return { ok: true, data: { optedOut, name: who.rows[0]?.name ?? "This person" } };
    },
    setRegion: async (personId, region) => {
      const r = await (await import("@/lib/compliance/region")).setRegionForPerson(db, ctx, { personId, region, idempotencyId: idem("region") });
      return r.ok ? { ok: true, data: null } : { ok: false, message: r.message };
    },
  };
  const view = await api.load();
  // Only a founder on the manual path needs the address stored (D-candidate: a plain visit to
  // Today writes nothing, BP-04a's resume test asserts settings_local stays empty).
  if (view.manual) await rememberFounderAddress(db, o.founderEmail());
  if (!view.manual && view.regions.length === 0 && view.items.length === 0) return null;
  return { api, view };
}
