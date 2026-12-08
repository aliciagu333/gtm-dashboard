"use client";
/**
 * Accounts (BP-05b; SCREENS_SPEC §5; F-S2-01/02/03). One tab per customer type (2+), plus a
 * Lessons tab; the segment board with counts that always carry their denominator; pre-seed
 * Keep / Reframe / Kill past the floor; the account list (sort and filter on every column, the
 * Series A+ tier filter); "Why this rank" in words; and "Research more accounts" through the
 * estimate. Fit is only ever "Meets N of 10" (UI-59). Tab, sort and filters live in the URL
 * (UI-55); the scroll position is kept per URL for Back.
 */
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { readAccountList, viewAccountList, type AccountListData, type AccountRow, type SortKey } from "@/lib/accounts/list";
import type { AccountsInitial } from "@/lib/app/accounts-initial";
import type { SegmentCard, SegmentDecision, SegmentState } from "@/lib/accounts/segments";
import type { BulkEstimate } from "@/lib/cost/estimate";
import { DEFAULT_LIST_STATE, listStateFromSearch, listStateToSearch, type ListState } from "@/lib/accounts/url-state";
import { recallListScroll, rememberAccountName, rememberListScroll } from "@/lib/accounts/session-memory";
import { formatCount, formatUsdUpTo } from "@/lib/ui/format-number";
import { formatShortDate } from "@/lib/ui/format-date";
import { Button } from "@/components/ds/Button";
import { NameText } from "@/components/ds/NameText";
import type React from "react";
import { StatusLine } from "@/components/ds/StatusLine";
import { UndoToast } from "@/components/ds/UndoToast";
// BP-19: loaded on demand so lessons stay out of the Accounts first-load bundle (UI-92).
const LessonsList = dynamic(() => import("@/components/learning/LessonsPanel").then((m) => m.LessonsList), { ssr: false });
const LearningExtras = dynamic(() => import("@/components/learning/LearningExtras").then((m) => m.LearningExtras), { ssr: false });
const Suggestions = dynamic(() => import("@/components/learning/LessonsPanel").then((m) => m.Suggestions), { ssr: false });
import type { LessonsView } from "@/lib/app/learning-view";
import { BulkTriage, SavedViews } from "./TriageBar";
import { EnrichBar } from "./EnrichBar";
import type { EnrichDeps } from "@/lib/enrich/actions";
import { OwnerPicker, type Teammate } from "@/components/team/OwnerPicker";

const PAGE = 200;
const LESSONS = "lessons";
const STATE_WORD: Record<SegmentState, string> = { active: "Active", keep: "Keep", reframe: "Reframe", killed: "Killed" };
const DECISIONS: { d: SegmentDecision; label: string; explain: string }[] = [
  { d: "keep", label: "Keep", explain: "Keep this customer type and keep finding accounts for it." },
  { d: "reframe", label: "Reframe", explain: "Rethink this customer type before finding more accounts." },
  { d: "kill", label: "Kill", explain: "Stop this customer type. No new accounts are found for it." },
];

interface Column {
  key: SortKey;
  header: string;
}
const COLUMNS: Column[] = [
  { key: "company", header: "Company" },
  { key: "fit", header: "Meets" },
  { key: "reason", header: "Reason to reach out" },
  { key: "signal", header: "Signal" },
  { key: "strength", header: "Evidence" },
  { key: "last_contacted", header: "Last contacted" },
  { key: "owner", header: "Owner" },
  { key: "stage_track", header: "Stage" },
];

let seq = 0;
const idem = (label: string) => `${label}-${++seq}-${crypto.randomUUID()}`;

const currentUrl = (): string => `${window.location.pathname}${window.location.search}`;

export function AccountsScreen({
  db,
  ws,
  zone,
  nowMs,
  initial,
  enrich,
  team,
  headExtra,
}: {
  /** A control beside "Research more" (BP-09 Approve all); it reports through this screen's one status line. */
  headExtra?: (onStatus: (message: string) => void) => React.ReactNode;
  db: Db;
  ws: string;
  zone: string;
  nowMs: () => number;
  /** BP-32: in a shared workspace, the Owner and Admins pick each account's owner (ACCT.owner). */
  team?: { ctx: ActionContext; teammates: Teammate[] } | null;
  /** What the app read before it marked storage ready, so the first paint is the real list. */
  initial?: AccountsInitial | null;
  /** BP-30: data vendors with the founder's own key (none in production). */
  enrich?: EnrichDeps | null;
}) {
  const ctx: ActionContext = useMemo(() => ({ role: "owner", ws, actorId: null }), [ws]);
  const locale = typeof navigator !== "undefined" && navigator.language ? navigator.language : "en-US";
  const [state, setState] = useState<ListState>(initial?.listState ?? DEFAULT_LIST_STATE);
  const [board, setBoard] = useState<{ stage: string | null; segments: SegmentCard[] } | null>(initial?.board ?? null);
  const [data, setData] = useState<AccountListData | null>(initial && initial.list !== "error" ? initial.list : null);
  const [loadError, setLoadError] = useState(initial?.list === "error");
  const [shown, setShown] = useState(PAGE);
  const [status, setStatus] = useState("");
  const [confirm, setConfirm] = useState<{ segmentId: string; d: SegmentDecision } | null>(null);
  const [undo, setUndo] = useState<{ segmentId: string; previous: SegmentState; message: string } | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [deciding, setDeciding] = useState(false);
  // BP-19: lessons and decision-rule prompts (Suggestions), read after the list.
  const [learning, setLearning] = useState<LessonsView | null>(null);
  const loadLearning = useCallback(async () => {
    try {
      setLearning(await (await import("@/components/learning/LessonsPanel")).loadLessonsView(db, ws, nowMs, zone));
    } catch {
      setLearning(null);
    }
  }, [db, ws, nowMs, zone]);
  useEffect(() => {
    // After the list paints (UI-92): the lessons read never delays the first row.
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(() => void loadLearning(), { timeout: 2000 });
      return () => window.cancelIdleCallback(id);
    }
    const t = setTimeout(() => void loadLearning(), 300);
    return () => clearTimeout(t);
  }, [loadLearning]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const skipBoardRef = useRef(!!initial);
  const skipListRef = useRef(!!initial);
  const restoredRef = useRef(false);

  const segments = board?.segments ?? [];
  const tabbed = segments.length >= 2;
  const lessons = tabbed && state.tab === LESSONS;
  const current: SegmentCard | null = useMemo(() => {
    if (segments.length === 0) return null;
    if (!tabbed) return segments[0];
    return segments.find((s) => s.segmentId === state.tab) ?? segments[0];
  }, [segments, tabbed, state.tab]);

  // Keep the URL in step with the tab, sort and filters (replace, so Back leaves the screen).
  const setUrlState = useCallback((next: ListState) => {
    setState(next);
    setShown(PAGE);
    const url = `${window.location.pathname}${listStateToSearch(next)}`;
    window.history.replaceState(window.history.state, "", url);
  }, []);

  const loadBoard = useCallback(async () => {
    const { segmentBoard } = await import("@/lib/accounts/segments");
    setBoard(await segmentBoard(db, ws, { locale }));
  }, [db, ws, locale]);

  const segmentId = tabbed ? (current?.segmentId ?? null) : null;
  const loadList = useCallback(async () => {
    setLoadError(false);
    try {
      setData(await readAccountList(db, ws, { segmentId }));
    } catch {
      setData(null);
      setLoadError(true);
    }
  }, [db, ws, segmentId]);

  useEffect(() => {
    if (skipBoardRef.current) {
      skipBoardRef.current = false;
      return;
    }
    void loadBoard();
  }, [loadBoard]);

  useEffect(() => {
    if (!board) return;
    if (skipListRef.current) {
      skipListRef.current = false;
      if (initial && initial.segmentId === segmentId) return;
    }
    void loadList();
  }, [board, loadList, initial, segmentId]);

  const view = useMemo(() => {
    if (!data) return null;
    return viewList(data, state);
  }, [data, state]);

  // Back: put the page where it was for this exact URL (UI-55).
  useEffect(() => {
    if (!view || restoredRef.current) return;
    restoredRef.current = true;
    const saved = recallListScroll(currentUrl());
    if (saved !== null) {
      requestAnimationFrame(() => window.scrollTo(0, saved));
    }
  }, [view]);

  useEffect(() => {
    const save = () => rememberListScroll(currentUrl(), window.scrollY);
    window.addEventListener("pagehide", save);
    return () => window.removeEventListener("pagehide", save);
  }, []);

  const onSort = (key: SortKey) => {
    const same = state.sort === key;
    setUrlState({ ...state, sort: key, dir: same ? (state.dir === "asc" ? "desc" : "asc") : "asc" });
  };

  const onDecide = async () => {
    if (!confirm || !current) return;
    const previous = current.state;
    const chosen = confirm;
    // Close the confirm at once (before any await); the buttons stay hidden until the board reloads.
    setConfirm(null);
    setDeciding(true);
    const { decideSegment } = await import("@/lib/accounts/segments");
    const r = await decideSegment(db, ctx, { segmentId: chosen.segmentId, decision: chosen.d, idempotencyId: idem("seg") });
    if (!r.ok) {
      setStatus(r.message);
      setDeciding(false);
      return;
    }
    const word = STATE_WORD[r.data?.to ?? "active"];
    const message = `Customer type marked ${word}.`;
    setStatus(message);
    setUndo({ segmentId: chosen.segmentId, previous, message });
    await loadBoard();
    setDeciding(false);
  };

  const onUndo = async () => {
    if (!undo) return;
    const { undoSegmentDecision } = await import("@/lib/accounts/segments");
    const r = await undoSegmentDecision(db, ctx, { segmentId: undo.segmentId, previous: undo.previous, idempotencyId: idem("undo") });
    setUndo(null);
    setStatus(r.ok ? "Undone." : r.message);
    await loadBoard();
  };

  const tabs = tabbed ? [...segments.map((s) => ({ id: s.segmentId, label: s.hypothesis })), { id: LESSONS, label: "Lessons" }] : [];
  const selectedTab = lessons ? LESSONS : (current?.segmentId ?? null);

  return (
    <div className="accounts">
      <div className="accounts-head">
        <h1>Accounts</h1>
        <ResearchMore db={db} ctx={ctx} zone={zone} nowMs={nowMs} onStatus={setStatus} />
        {headExtra ? headExtra(setStatus) : null}
      </div>

      {!board ? <p className="wrap">Loading your accounts…</p> : null}

      {learning ? <Suggestions db={db} ctx={ctx} view={learning} onChanged={loadLearning} /> : null}

      {tabbed ? (
        <div role="tablist" aria-label="Customer types" className="tabs">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={selectedTab === t.id}
              aria-controls="accounts-panel"
              tabIndex={selectedTab === t.id ? 0 : -1}
              className="tab wrap"
              data-contract={t.id === LESSONS ? "ACCTS.tab.lessons" : "ACCTS.tab"}
              onClick={() => setUrlState({ ...state, tab: t.id })}
              onKeyDown={(e) => {
                if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                const i = tabs.findIndex((x) => x.id === selectedTab);
                const next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
                setUrlState({ ...state, tab: next.id });
                document.getElementById(`tab-${next.id}`)?.focus();
              }}
            >
              {t.id === LESSONS ? t.label : <NameText text={t.label} />}
            </button>
          ))}
        </div>
      ) : null}

      <div id="accounts-panel" role={tabbed ? "tabpanel" : undefined} aria-labelledby={tabbed && selectedTab ? `tab-${selectedTab}` : undefined}>
        {lessons ? (
          <>
            {learning ? <LessonsList view={learning} /> : <p className="wrap">Lessons appear after your first replies</p>}
            {/* BP-28: suggestions, What changed and variant detail. */}
            <LearningExtras db={db} ctx={ctx} nowMs={nowMs} />
          </>
        ) : board ? (
          <>
            {current ? (
              <SegmentBoardCard card={current} decideHidden={!!confirm || deciding} onDecide={(d) => setConfirm({ segmentId: current.segmentId, d })} />
            ) : null}
            {undo ? (
              <UndoToast
                message={undo.message}
                undo={{ contract: "SEG.decide", label: "Undo" }}
                onUndo={() => void onUndo()}
                onClose={() => setUndo(null)}
              />
            ) : null}
            <SavedViews db={db} ctx={ctx} state={state} onApply={setUrlState} onStatus={setStatus} />
            {enrich ? (
              <EnrichBar
                db={db}
                ctx={ctx}
                deps={enrich}
                nowMs={nowMs}
                accountIds={selected.size ? [...selected] : (data?.items ?? []).slice(0, shown).map((r) => r.row.accountId)}
                onDone={() => void loadList()}
                onStatus={setStatus}
              />
            ) : null}
            <BulkTriage
              db={db}
              ctx={ctx}
              zone={zone}
              nowMs={nowMs}
              selected={[...selected]}
              names={Object.fromEntries((data?.items ?? []).map((r) => [r.row.accountId, r.row.company]))}
              onDone={() => {
                setSelected(new Set());
                void loadList();
              }}
              onStatus={setStatus}
            />
            <AccountList
              view={view}
              selected={selected}
              onSelect={(ids, on) =>
                setSelected((cur) => {
                  const next = new Set(cur);
                  for (const id of ids) (on ? next.add(id) : next.delete(id));
                  return next;
                })
              }
              loadError={loadError}
              stage={board.stage}
              state={state}
              shown={shown}
              locale={locale}
              zone={zone}
              open={open}
              segmentEmpty={current ? current.accounts === 0 : (data?.items.length ?? 1) === 0}
              onToggle={(id) => setOpen((o) => ({ ...o, [id]: !o[id] }))}
              renderOwner={
                team && team.teammates.length > 1
                  ? (r) => <OwnerPicker db={db} ctx={team.ctx} accountId={r.accountId} current={r.owner} teammates={team.teammates} onChanged={() => void loadList()} />
                  : undefined
              }
              onSort={onSort}
              onFilter={(next) => setUrlState(next)}
              onClear={() => setUrlState({ ...DEFAULT_LIST_STATE, tab: state.tab, sort: state.sort, dir: state.dir })}
              onMore={() => setShown((n) => n + PAGE)}
              onRetry={() => void loadList()}
            />
          </>
        ) : null}
      </div>

      {confirm && current ? (
        <ConfirmDecision
          decision={confirm.d}
          hypothesis={current.hypothesis}
          onConfirm={() => void onDecide()}
          onCancel={() => setConfirm(null)}
        />
      ) : null}
      <StatusLine message={status} />
    </div>
  );
}

function viewList(data: AccountListData, s: ListState): { rows: AccountRow[]; total: number } {
  const filter = {
    ...(s.owner ? { owner: s.owner } : {}),
    ...(s.tier ? { tier: s.tier } : {}),
    ...(s.strength ? { strength: s.strength } : {}),
    ...(s.last ? { lastContacted: s.last } : {}),
  };
  return viewAccountList(data, { sort: s.sort === "rank" ? null : { key: s.sort, dir: s.dir }, filter });
}

function SegmentBoardCard({ card, decideHidden, onDecide }: { card: SegmentCard; decideHidden: boolean; onDecide: (d: SegmentDecision) => void }) {
  return (
    <section className="card segment-card" aria-labelledby="seg-h">
      <h2 id="seg-h" className="wrap">
        <NameText text={card.hypothesis} />
      </h2>
      {card.state !== "active" ? (
        <p>
          <span className="state-chip">{STATE_WORD[card.state]}</span>
        </p>
      ) : null}
      {card.stage === "pre_seed" ? <p className="wrap">Keep or kill rule: {card.keepKillRule}</p> : null}
      {card.killSignal ? <p className="wrap">Kill signal: {card.killSignal}</p> : null}
      <ul className="count-lines">
        {card.countLines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {card.showDecision && !decideHidden ? (
        <div className="stack" role="group" aria-label="Decide this customer type">
          <p className="wrap">You have reached {card.firstTouched} accounts with a first message. Decide what to do next.</p>
          {DECISIONS.map((x) => (
            <Button key={x.d} contract="SEG.decide" onClick={() => onDecide(x.d)}>
              {x.label}
            </Button>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function ConfirmDecision({
  decision,
  hypothesis,
  onConfirm,
  onCancel,
}: {
  decision: SegmentDecision;
  hypothesis: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const x = DECISIONS.find((d) => d.d === decision)!;
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} className="report-dialog" aria-labelledby="decide-h" onCancel={onCancel}>
      <h2 id="decide-h">{x.label} this customer type?</h2>
      <p className="wrap">
        <NameText text={hypothesis} />
      </p>
      <p className="wrap">{x.explain} You can undo it right after.</p>
      <div className="stack">
        <Button contract="SEG.decide" primary onClick={onConfirm}>
          {x.label}
        </Button>
        <Button contract="SEG.decide" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </dialog>
  );
}

function AccountList(p: {
  view: { rows: AccountRow[]; total: number } | null;
  loadError: boolean;
  stage: string | null;
  state: ListState;
  shown: number;
  locale: string;
  zone: string;
  open: Record<string, boolean>;
  segmentEmpty: boolean;
  selected: Set<string>;
  onSelect: (ids: string[], on: boolean) => void;
  onToggle: (id: string) => void;
  renderOwner?: (r: AccountRow) => ReactNode;
  onSort: (k: SortKey) => void;
  onFilter: (s: ListState) => void;
  onClear: () => void;
  onMore: () => void;
  onRetry: () => void;
}) {
  const { state } = p;
  const filtered = !!(state.owner || state.tier || state.strength || state.last);
  if (p.loadError) {
    return (
      <div className="empty card" role="alert">
        <p className="empty-status">We couldn&rsquo;t load your accounts.</p>
        <p className="empty-teach wrap">Nothing was lost. Try again in a moment.</p>
        <Button contract="LIST.retry" onClick={p.onRetry}>
          Try again
        </Button>
      </div>
    );
  }
  if (!p.view) return <p className="wrap">Loading your accounts…</p>;
  if (p.segmentEmpty && !filtered) {
    return (
      <div className="empty card">
        <p className="empty-status">No accounts yet</p>
        <p className="empty-teach wrap">Use &ldquo;Research more accounts&rdquo; to find companies that fit this customer type.</p>
      </div>
    );
  }
  const rows = p.view.rows.slice(0, p.shown);
  const select = <K extends "owner" | "tier" | "strength" | "last">(k: K, v: string) =>
    p.onFilter({ ...state, [k]: v === "" ? null : v } as ListState);
  return (
    <section aria-labelledby="list-h" className="account-list">
      <h2 id="list-h" className="sr-only">
        Account list
      </h2>
      <div className="filters">
        <div className="filter">
          <label htmlFor="f-owner">Owner</label>
          <select id="f-owner" data-contract="LIST.filter" value={state.owner ?? ""} onChange={(e) => select("owner", e.target.value)}>
            <option value="">Anyone</option>
            <option value="you">You</option>
            <option value="unassigned">Unassigned</option>
          </select>
        </div>
        {p.stage === "series_a_plus" ? (
          <div className="filter">
            <label htmlFor="f-tier">Tier</label>
            <select id="f-tier" data-contract="LIST.filter" value={state.tier ?? ""} onChange={(e) => select("tier", e.target.value)}>
              <option value="">Any</option>
              {(["A", "B", "C", "D"] as const).map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="filter">
          <label htmlFor="f-strength">Evidence strength</label>
          <select id="f-strength" data-contract="LIST.filter" value={state.strength ?? ""} onChange={(e) => select("strength", e.target.value)}>
            <option value="">Any</option>
            <option value="Strong">Strong</option>
            <option value="Some">Some</option>
            <option value="None">None</option>
          </select>
        </div>
        <div className="filter">
          <label htmlFor="f-last">Last contacted</label>
          <select id="f-last" data-contract="LIST.filter" value={state.last ?? ""} onChange={(e) => select("last", e.target.value)}>
            <option value="">Any time</option>
            <option value="never">Never</option>
            <option value="last_30_days">In the last 30 days</option>
            <option value="over_30_days">Over 30 days ago</option>
          </select>
        </div>
        <label className="row">
          <input
            type="checkbox"
            checked={rows.length > 0 && rows.every((r) => p.selected.has(r.accountId))}
            onChange={(e) => p.onSelect(rows.map((r) => r.accountId), e.target.checked)}
          />
          Select all shown
        </label>
        <p className="list-count">
          {formatCount(p.view.total, p.locale)} {p.view.total === 1 ? "account" : "accounts"}
        </p>
      </div>
      {p.view.total === 0 ? (
        <div className="empty card">
          <p className="empty-status">No accounts match these filters</p>
          <Button contract="LIST.filter.clear" onClick={p.onClear}>
            Clear filters
          </Button>
        </div>
      ) : null}
      <div className="table-scroll">
        <table className="stack-table accounts-table" aria-label="Accounts">
          <thead>
            <tr>
              {COLUMNS.map((c) => {
                const active = state.sort === c.key;
                return (
                  <th key={c.key} scope="col" aria-sort={active ? (state.dir === "asc" ? "ascending" : "descending") : "none"}>
                    <button type="button" className="sort" data-contract="LIST.sort" onClick={() => p.onSort(c.key)}>
                      {c.header}
                      <span aria-hidden="true">{active ? (state.dir === "asc" ? " ↑" : " ↓") : ""}</span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <AccountRowView
                key={r.accountId}
                r={r}
                locale={p.locale}
                zone={p.zone}
                open={!!p.open[r.accountId]}
                onToggle={p.onToggle}
                checked={p.selected.has(r.accountId)}
                onCheck={(on) => p.onSelect([r.accountId], on)}
                owner={p.renderOwner ? p.renderOwner(r) : undefined}
              />
            ))}
          </tbody>
        </table>
      </div>
      {p.view.rows.length > rows.length ? (
        <Button contract="LIST.more" onClick={p.onMore}>
          Show more accounts
        </Button>
      ) : null}
    </section>
  );
}

function AccountRowView({
  r,
  locale,
  zone,
  open,
  onToggle,
  checked,
  onCheck,
  owner,
}: {
  r: AccountRow;
  locale: string;
  zone: string;
  open: boolean;
  onToggle: (id: string) => void;
  checked: boolean;
  onCheck: (on: boolean) => void;
  owner?: ReactNode;
}) {
  const whyId = `why-${r.accountId}`;
  const last = r.lastContacted ? formatShortDate(Date.parse(r.lastContacted), zone, locale) : "Never";
  return (
    <tr data-contract="LIST.row">
      <th scope="row" className="wrap" data-label="Company">
        <span id={`sel-${r.accountId}`} hidden>
          Select
        </span>
        <input
          type="checkbox"
          aria-labelledby={`sel-${r.accountId} name-${r.accountId}`}
          checked={checked}
          onChange={(e) => onCheck(e.target.checked)}
        />{" "}
        <a
          id={`name-${r.accountId}`}
          href={`/accounts/view?id=${encodeURIComponent(r.accountId)}`}
          onClick={() => rememberAccountName(r.accountId, r.company)}
        >
          <NameText text={r.company} />
        </a>
        <div>
          <button
            type="button"
            className="disclosure"
            data-contract="LIST.rank.why"
            aria-expanded={open}
            aria-controls={whyId}
            onClick={() => onToggle(r.accountId)}
          >
            Why this rank
          </button>
          <ul id={whyId} className="why-list" hidden={!open}>
            {r.why.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      </th>
      <td data-label="Meets">
        {r.fitLabel}
        {r.requiredLabel ? <span className="fit-required"> · {r.requiredLabel}</span> : null}
      </td>
      <td className="wrap" data-label="Reason to reach out">
        <NameText text={r.reason} />
      </td>
      <td data-label="Signal">{r.signal ?? "None yet"}</td>
      <td data-label="Evidence">{r.strength}</td>
      <td data-label="Last contacted">{last}</td>
      <td data-label="Owner">{owner ?? r.owner}</td>
      <td data-label="Stage">{r.stageTrack}</td>
    </tr>
  );
}

function ResearchMore({
  db,
  ctx,
  zone,
  nowMs,
  onStatus,
}: {
  db: Db;
  ctx: ActionContext;
  zone: string;
  nowMs: () => number;
  onStatus: (s: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState("10");
  const [estimate, setEstimate] = useState<BulkEstimate | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const keyRef = useRef(idem("more"));

  const recompute = useCallback(
    async (raw: string) => {
      const { estimateResearchMore } = await import("@/lib/accounts/research-more");
      const n = Number(raw);
      const r = await estimateResearchMore(db, ctx.ws, { accounts: n });
      if (!r.ok) {
        setEstimate(null);
        setBlocked(r.message);
      } else {
        setBlocked(null);
        setEstimate(r.estimate);
      }
    },
    [db, ctx.ws],
  );

  const onOpen = () => {
    setOpen(true);
    setResult(null);
    keyRef.current = idem("more");
    void recompute(count);
  };

  const onStart = async () => {
    const { startResearchMore } = await import("@/lib/accounts/research-more");
    const r = await startResearchMore(db, ctx, { accounts: Number(count), nowMs: nowMs(), zone, idempotencyId: keyRef.current });
    if (r.ok) {
      setOpen(false);
      setEstimate(null);
      onStatus(r.message);
    } else {
      setResult(`Not started. ${r.message}`);
      onStatus(r.message);
    }
  };

  return (
    <div className="research-more">
      <Button contract="RESEARCH.more" primary ariaExpanded={open} ariaControls="research-more-panel" onClick={onOpen}>
        Research more accounts
      </Button>
      {open ? (
        <section id="research-more-panel" className="card" aria-labelledby="more-h">
          <h2 id="more-h">Research more accounts</h2>
          {blocked === "Finish step 0 first" ? (
            <>
              <p className="wrap">Finish step 0 first</p>
              <p className="wrap">
                <a href="/setup">Go to setup</a>
              </p>
              <Button contract="RESEARCH.more" onClick={() => setOpen(false)}>
                Close
              </Button>
            </>
          ) : (
            <>
              <label className="stack">
                <span>How many accounts</span>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  value={count}
                  onChange={(e) => {
                    setCount(e.target.value);
                    setResult(null);
                    void recompute(e.target.value);
                  }}
                />
              </label>
              {blocked ? <p className="field-error wrap">{blocked}</p> : null}
              {estimate ? (
                <>
                  <p className="wrap">
                    Research {estimate.accepted < estimate.requested ? `${estimate.accepted} of ${estimate.requested}` : estimate.accepted} accounts.
                    Estimated cost: up to {formatUsdUpTo(estimate.usd)} (our estimate). It counts against your daily limit.
                  </p>
                  {estimate.cappedReason ? <p className="wrap">{estimate.cappedReason}</p> : null}
                </>
              ) : null}
              {result ? <p className="notice wrap">{result}</p> : null}
              <div className="stack">
                <Button contract="RESEARCH.more" primary disabled={!estimate} onClick={() => void onStart()}>
                  Start
                </Button>
                <Button
                  contract="RESEARCH.more"
                  onClick={() => {
                    setOpen(false);
                    setEstimate(null);
                    setResult(null);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </>
          )}
        </section>
      ) : null}
    </div>
  );
}
