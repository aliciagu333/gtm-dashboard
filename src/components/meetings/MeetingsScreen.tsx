"use client";

/**
 * BP-17 Meetings page (SCREENS_SPEC §5): the week's meetings as company cards, the prep kit
 * ("Say this" first, every fact with its source or "No history yet"), and the after-call outcome
 * card (paste notes, one-step confirm, "They didn't show", the ladder rung at pre-seed). Every change
 * goes through src/lib/meetings/* (the action wrapper). Nothing here sends anything: the follow-up
 * is a draft for the founder to review. Model-written text is shown only as plain text.
 */
import { EmptyState } from "@/components/ds/EmptyState";
import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { PlainText } from "@/lib/ui/plain-text";
import { Button } from "../ds/Button";
import type {
  MeetingCard,
  MeetingsDeps,
  MeetingsView,
} from "@/lib/app/meetings-view";
import type { Kit } from "@/lib/meetings/kit";
import type { Outcome } from "@/lib/meetings/outcome";
import type { UpcomingMeeting } from "@/lib/meetings/prep";
import type { PrivateFiles } from "@/lib/meetings/private-files";
import { meetingAgents } from "@/lib/app/meeting-agents";

const PipelineView = dynamic(
  () => import("./PipelineView").then((m) => m.PipelineView),
  { ssr: false },
);

type Clock = () => number;

// BP-27 extras load on demand, so the first-load budget holds (tests/perf).
const KitExtras = dynamic(() => import("./KitExtras").then((m) => m.KitExtras), { ssr: false });
// BP-30 recording and practice tools and BP-32's coaching note, mounted on each meeting card.
const MeetingTools = dynamic(() => import("../later/LaterPanels").then((m) => m.MeetingTools), { ssr: false });
const CoachNote = dynamic(() => import("../team/CoachNote").then((m) => m.CoachNote), { ssr: false });
const PipelineExtras = dynamic(() => import("./PipelineExtras").then((m) => m.PipelineExtras), { ssr: false });

const RUNGS: Array<[string, string]> = [
  ["none", "None this time"],
  ["user_call", "A user call"],
  ["intro", "An intro"],
  ["artifact", "An artifact or data"],
  ["design_partner", "Design-partner agreement"],
  ["paid_pilot", "Paid pilot"],
];
const CLOSE: Array<[string, string]> = [
  ["", "No close reason"],
  ["no_budget", "No budget"],
  ["no_need", "No real need"],
  ["bad_timing", "Bad timing"],
  ["chose_other", "Chose another option"],
  ["no_decision", "No decision"],
  ["not_a_fit", "Not a fit"],
  ["other", "Other"],
];

export function MeetingsScreen({
  db,
  ctx: ctxIn,
  zone,
  nowMs,
  deps,
  initialId,
  initialView,
  refreshKey = 0,
}: {
  db: Db;
  ctx: ActionContext;
  zone: string;
  nowMs: Clock;
  deps: MeetingsDeps | null;
  initialId: string | null;
  initialView?: string | null;
  refreshKey?: number;
}) {
  // The parent passes a fresh ctx object each render; key it on its fields so prep runs once per open (D522).
  const ctx = useMemo<ActionContext>(
    () => ({ role: ctxIn.role, ws: ctxIn.ws, actorId: ctxIn.actorId }),
    [ctxIn.role, ctxIn.ws, ctxIn.actorId],
  );
  const [tab, setTab] = useState<"week" | "pipeline">(
    initialView === "pipeline" ? "pipeline" : "week",
  );
  const [view, setView] = useState<MeetingsView | null>(null);
  const [alerts, setAlerts] = useState<UpcomingMeeting[]>([]);
  const [openId, setOpenId] = useState<string | null>(initialId);
  const [status, setStatus] = useState<string | null>(null);
  // BP-30: this device's private file store (null where the browser has none) and free space.
  const [files, setFiles] = useState<PrivateFiles | null>(null);
  const [storageOk, setStorageOk] = useState(true);
  // BP-32: the coaching note is for a teammate, so it shows once the workspace has one.
  const [hasTeam, setHasTeam] = useState(false);
  const agents = useMemo(() => meetingAgents(deps), [deps]);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { devicePrivateFiles } = await import("@/lib/meetings/private-files");
      const f = await devicePrivateFiles().catch(() => null);
      const est = await globalThis.navigator?.storage?.estimate?.().catch(() => null);
      const free = est && typeof est.quota === "number" ? est.quota - (est.usage ?? 0) : null;
      const team = await db.query<{ n: number }>("select count(*)::int as n from memberships where workspace_id = $1 and status = 'active' and role <> 'owner'", [ctx.ws]);
      if (cancelled) return;
      setFiles(f);
      setStorageOk(free === null || free > 100 * 1024 * 1024);
      setHasTeam(Number(team.rows[0]?.n ?? 0) > 0);
    })();
    return () => {
      cancelled = true;
    };
  }, [db, ctx.ws]);

  const reload = useCallback(async () => {
    const [{ loadMeetingsView }, { dueAlerts }] = await Promise.all([
      import("@/lib/app/meetings-view"),
      import("@/lib/meetings/prep"),
    ]);
    setView(await loadMeetingsView(db, ctx.ws, { nowMs: nowMs(), zone }));
    setAlerts(await dueAlerts(db, ctx.ws, nowMs(), zone));
  }, [db, ctx.ws, nowMs, zone]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await reload();
      if (deps) {
        const [{ ensureKits }, { runPrepNotifications }] = await Promise.all([
          import("@/lib/app/meetings-view"),
          import("@/lib/meetings/prep"),
        ]);
        const built = await ensureKits(db, ctx, deps, nowMs());
        await runPrepNotifications(db, { ws: ctx.ws, nowMs: nowMs(), zone });
        if (built && !cancelled) await reload();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [db, ctx, deps, nowMs, zone, reload]);

  const all = view?.days.flatMap((d) => d.cards) ?? [];
  const open = all.find((c) => c.meetingId === openId) ?? null;
  const [params, setParams] = useState<URLSearchParams | null>(null);
  useEffect(() => setParams(new URLSearchParams(window.location.search)), []);
  const pipeline = params?.get("filter") === "pipeline" || params?.get("view") === "pipeline";

  return (
    <>
      <h1>Meetings</h1>
      <div className="stack" role="group" aria-label="Show">
        <button
          type="button"
          className="btn"
          aria-pressed={tab === "week"}
          onClick={() => setTab("week")}
        >
          This week
        </button>
        <button
          type="button"
          className="btn"
          aria-pressed={tab === "pipeline"}
          onClick={() => setTab("pipeline")}
        >
          Pipeline
        </button>
      </div>
      {tab === "pipeline" ? (
        <PipelineView db={db} ctx={ctx} nowMs={nowMs} refreshKey={refreshKey} />
      ) : null}
      {alerts.map((a) => (
        <p key={a.meetingId} className="banner wrap" role="status">
          Starting soon: <PlainText>{a.company}</PlainText> at {a.when}.{" "}
          <button type="button" onClick={() => setOpenId(a.meetingId)}>
            Open prep
          </button>
        </p>
      ))}
      <p className="wrap muted">
        Prep alerts show here while the app is open. When it&rsquo;s closed,
        your booking tool&rsquo;s own reminders cover you.
      </p>
      {!deps ? (
        <p className="wrap muted">
          Add your Claude key in Settings to build prep kits and read your
          notes.
        </p>
      ) : null}
      {status ? (
        <p className="wrap" role="status">
          {status}
        </p>
      ) : null}
      {pipeline || tab === "pipeline" ? <PipelineExtras db={db} ctx={ctx} nowMs={nowMs} playbookId={params?.get("playbook") ?? null} onStatus={setStatus} /> : null}
      {tab === "week" ? (
        <>
          {!view ? (
            <p className="wrap">Loading your meetings…</p>
          ) : view.days.length === 0 ? (
            <EmptyState
              status="No meetings this week or next"
              teach="When a prospect books, it shows here with a prep note ready."
              action={{ contract: "CMP.empty.action", label: "Review accounts", href: "/" }}
            />
          ) : (
            view.days.map((d) => (
              <section key={d.day} aria-label={d.day}>
                <h2>{d.day}</h2>
                <ul className="plain-list">
                  {d.cards.map((c) => (
                    <li key={c.meetingId} className="card">
                      <p className="wrap">
                        <strong>
                          <PlainText>{c.company}</PlainText>
                        </strong>
                        {c.person ? (
                          <>
                            {" · "}
                            <PlainText>{c.person}</PlainText>
                          </>
                        ) : null}
                      </p>
                      <p className="wrap muted">
                        {c.when}
                        {c.attendeeWhen ? ` (${c.attendeeWhen} for them)` : ""}
                        {c.status === "no_show"
                          ? " · didn't show"
                          : c.outcomeConfirmed
                            ? " · outcome saved"
                            : ""}
                      </p>
                      <Button
                        contract="MEET.open_prep"
                        ariaExpanded={openId === c.meetingId}
                        ariaControls="meeting-detail"
                        onClick={() =>
                          setOpenId(openId === c.meetingId ? null : c.meetingId)
                        }
                      >
                        {c.past ? "Open meeting" : "Open prep"}
                      </Button>
                      <MeetingTools db={db} ctx={ctx} meetingId={c.meetingId} files={files} storageOk={storageOk} agents={agents} nowMs={nowMs} hasKit={c.hasKit} />
                      {hasTeam && c.hasKit && ctx.role === "owner" ? <CoachNote db={db} ctx={ctx} meetingId={c.meetingId} /> : null}
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
          {open ? (
            <div id="meeting-detail">
              <KitView db={db} ctx={ctx} card={open} deps={deps} nowMs={nowMs} zone={zone} onStatus={setStatus} />
              {open.past && open.status !== "no_show" ? (
                <OutcomeCard
                  db={db}
                  ctx={ctx}
                  card={open}
                  preSeed={view?.companyStage === "pre_seed"}
                  deps={deps}
                  nowMs={nowMs}
                  onChanged={(msg) => {
                    setStatus(msg);
                    void reload();
                  }}
                />
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </>
  );
}

function KitView({
  db, ctx, card, deps, nowMs, zone, onStatus,
}: { db: Db; ctx: ActionContext; card: MeetingCard; deps: MeetingsDeps | null; nowMs: Clock; zone: string; onStatus: (m: string) => void }) {
  const [kit, setKit] = useState<Kit | null | undefined>(undefined);
  const [openSec, setOpenSec] = useState<string | null>(null);
  useEffect(() => {
    void (async () =>
      setKit(
        await (
          await import("@/lib/meetings/kit")
        ).getKit(db, ctx.ws, card.meetingId),
      ))();
  }, [db, ctx.ws, card.meetingId, card.hasKit]);
  const sourceOf = (ref: string) => kit?.sources.find((s) => s.ref === ref);
  return (
    <section aria-label="Prep kit" className="card">
      {kit === undefined ? (
        <p className="wrap">Loading the prep kit…</p>
      ) : kit === null ? (
        <p className="wrap">
          The prep kit isn&rsquo;t ready yet. It&rsquo;s built while the app is
          open, the week before the meeting.
        </p>
      ) : (
        <>
          <h2>Say this</h2>
          {kit.label ? (
            <p className="wrap muted">This kit is {kit.label}.</p>
          ) : null}
          <p className="wrap">
            <PlainText>{kit.sayThis}</PlainText>
          </p>
          {kit.sections.map((s) => {
            const id = `kit-${s.key}`;
            return (
              <div key={s.key}>
                <h3>
                  <button
                    type="button"
                    className="disclosure"
                    data-contract="KIT.section"
                    aria-expanded={openSec === s.key}
                    aria-controls={id}
                    onClick={() => setOpenSec(openSec === s.key ? null : s.key)}
                  >
                    {s.title}
                  </button>
                </h3>
                <div id={id} hidden={openSec !== s.key}>
                  {s.items.length === 0 ? (
                    <p className="wrap muted">{s.emptyText}</p>
                  ) : (
                    <ul>
                      {s.items.map((it, i) => (
                        <li key={i} className="wrap">
                          <PlainText>{it.text}</PlainText>
                          <span className="muted">
                            {" "}
                            Source:{" "}
                            <PlainText>
                              {it.refs
                                .map((r) => sourceOf(r)?.label ?? r)
                                .join("; ")}
                            </PlainText>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            );
          })}
          <h3>Qualification</h3>
          <ul>
            {kit.qualification.map((q) => (
              <li key={q.field}>
                {q.label}: {q.state}
              </li>
            ))}
          </ul>
          {kit.interviewGuide ? (
            <>
              <h3>Interview guide</h3>
              {kit.interviewGuide.map((g) => (
                <div key={g.title}>
                  <p className="section-label">{g.title}</p>
                  <ul>
                    {g.prompts.map((p) => (
                      <li key={p} className="wrap">
                        {p}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {kit.commitmentRate ? (
                <p className="wrap">
                  Commitments so far: {kit.commitmentRate.text}
                </p>
              ) : null}
            </>
          ) : null}
          <KitExtras db={db} ctx={ctx} kit={kit} meetingId={card.meetingId} ai={deps?.askAi ?? null} nowMs={nowMs} zone={zone} onStatus={onStatus} />
        </>
      )}
    </section>
  );
}

function OutcomeCard({
  db,
  ctx,
  card,
  preSeed,
  deps,
  nowMs,
  onChanged,
}: {
  db: Db;
  ctx: ActionContext;
  card: MeetingCard;
  preSeed: boolean;
  deps: MeetingsDeps | null;
  nowMs: Clock;
  onChanged: (msg: string) => void;
}) {
  const [o, setO] = useState<Outcome | null>(null);
  const [notes, setNotes] = useState("");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [stage, setStage] = useState("discovery");
  const [nextStep, setNextStep] = useState("");
  const [nextDate, setNextDate] = useState("");
  const [qualified, setQualified] = useState(false);
  const [closeReason, setCloseReason] = useState("");
  const [rung, setRung] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const out = await (
      await import("@/lib/meetings/outcome")
    ).getOutcome(db, ctx.ws, card.meetingId);
    setO(out);
    setStage(out.stageReached ?? "discovery");
    setNextStep(out.nextStep ?? "");
    setNextDate(out.nextStepDate ?? "");
    setQualified(out.qualified);
    setCloseReason(out.closeReason ?? "");
    setRung(out.ladderRung ?? "");
  }, [db, ctx.ws, card.meetingId]);
  useEffect(() => {
    void load();
  }, [load]);

  const edit = async (
    field: "nextStep" | "nextStepDate" | "stageReached",
    value: string,
    before: string | null,
  ) => {
    if ((before ?? "") === value) return;
    await (
      await import("@/lib/meetings/outcome")
    ).editOutcomeField(db, ctx, {
      meetingId: card.meetingId,
      field,
      value,
      nowMs: nowMs(),
    });
  };

  const onPrefill = async () => {
    if (!deps)
      return setError("Add your Claude key in Settings to read notes.");
    const r = await (
      await import("@/lib/meetings/outcome")
    ).prefillOutcome(db, ctx, {
      meetingId: card.meetingId,
      text: notes,
      ...deps,
      nowMs: nowMs(),
    });
    if (!r.ok) return setError(r.message);
    setError(null);
    await load();
  };

  const onConfirm = async () => {
    const m = await import("@/lib/meetings/outcome");
    const r = await m.confirmOutcome(db, ctx, {
      meetingId: card.meetingId,
      fields: {
        stageReached: stage,
        qualified,
        nextStep: nextStep || null,
        nextStepDate: nextDate || null,
        closeReason: closeReason || null,
        ladderRung: rung || null,
      },
      nowMs: nowMs(),
    });
    if (!r.ok) return setError(r.message);
    setError(null);
    await load();
    onChanged(m.OUTCOME_MESSAGES.confirmed);
  };

  const onNoShow = async () => {
    const r = await (
      await import("@/lib/meetings/outcome")
    ).markNoShow(db, ctx, { meetingId: card.meetingId, nowMs: nowMs() });
    if (!r.ok) return setError(r.message);
    onChanged("Marked as didn't show.");
  };

  if (!o) return null;
  if (o.confirmed)
    return (
      <section aria-label="Outcome" className="card">
        <h2>Outcome saved</h2>
        <p className="wrap">
          Next step: {o.nextStep ? <PlainText>{o.nextStep}</PlainText> : "none"}
          {o.nextStepDate ? ` on ${o.nextStepDate}` : ""}
        </p>
        {o.followupDraft ? (
          <>
            <h3>Follow-up draft, waiting for your review</h3>
            <p className="wrap muted">
              Nothing is sent from here. Copy it into your email when it reads
              right.
            </p>
            <p className="wrap meetings-draft">{o.followupDraft}</p>
          </>
        ) : null}
      </section>
    );

  return (
    <section aria-label="Outcome" className="card">
      <h2>How did it go?</h2>
      <div className="stack">
        <Button
          contract="OUTCOME.paste"
          ariaExpanded={pasteOpen}
          ariaControls="outcome-paste"
          onClick={() => setPasteOpen((v) => !v)}
        >
          Paste notes or transcript
        </Button>
        <Button contract="OUTCOME.noshow" onClick={() => void onNoShow()}>
          They didn&rsquo;t show
        </Button>
      </div>
      <div id="outcome-paste" hidden={!pasteOpen}>
        <div className="field">
          <label htmlFor="outcome-notes">Your notes or the transcript</label>
          <textarea
            id="outcome-notes"
            rows={6}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
        <Button contract="OUTCOME.paste" onClick={() => void onPrefill()}>
          Use these notes
        </Button>
      </div>
      <div className="field">
        <label htmlFor="outcome-stage">Stage reached</label>
        <select
          id="outcome-stage"
          value={stage}
          onChange={(e) => setStage(e.target.value)}
          onBlur={() => void edit("stageReached", stage, o.stageReached)}
        >
          <option value="discovery">Discovery</option>
          <option value="demo">Demo</option>
          <option value="evaluation">Evaluation</option>
          <option value="proposal">Proposal</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="outcome-next">Next step</label>
        <input
          id="outcome-next"
          value={nextStep}
          onChange={(e) => setNextStep(e.target.value)}
          onBlur={() => void edit("nextStep", nextStep, o.nextStep)}
        />
      </div>
      <div className="field">
        <label htmlFor="outcome-next-date">Next step date</label>
        <input
          id="outcome-next-date"
          type="date"
          value={nextDate}
          onChange={(e) => setNextDate(e.target.value)}
          onBlur={() => void edit("nextStepDate", nextDate, o.nextStepDate)}
        />
      </div>
      <div className="field">
        <label>
          <input
            type="checkbox"
            checked={qualified}
            onChange={(e) => setQualified(e.target.checked)}
          />{" "}
          Qualified: a real problem with a cost, and a reason to keep going
        </label>
      </div>
      <div className="field">
        <label htmlFor="outcome-close">Close reason</label>
        <select
          id="outcome-close"
          value={closeReason}
          onChange={(e) => setCloseReason(e.target.value)}
        >
          {CLOSE.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      {preSeed ? (
        <fieldset data-contract="LADDER.rung">
          <legend>Commitment they made</legend>
          {RUNGS.map(([v, l]) => (
            <label key={v} className="choice">
              <input
                type="radio"
                name="ladder-rung"
                value={v}
                checked={rung === v}
                onChange={() => setRung(v)}
              />{" "}
              {l}
            </label>
          ))}
        </fieldset>
      ) : null}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="stack">
        <Button
          contract="OUTCOME.confirm"
          primary
          onClick={() => void onConfirm()}
        >
          Save outcome
        </Button>
      </div>
    </section>
  );
}
