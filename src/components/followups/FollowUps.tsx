"use client";

/**
 * BP-26 part 2 follow-up panels (F-S4-17, F-S5-04..F-S5-11). Each panel reads its rows through
 * src/lib/app/followups-view.ts and changes state only through the lib actions (the action
 * wrapper). Nothing here sends: drafts wait for the Owner's approval.
 */
import { useCallback, useEffect, useState } from "react";
import { Button } from "../ds/Button";
import { NameText } from "../ds/NameText";
import type { Db } from "@/lib/db/open";
import * as v from "@/lib/app/followups-view";

type Page = "accounts" | "home" | "replies" | "meetings";

export function FollowUps({
  db,
  ws,
  page,
  zone,
  nowMs,
}: {
  db: Db;
  ws: string;
  page: Page;
  zone: string;
  nowMs: () => number;
}) {
  if (page === "accounts") {
    return (
      <>
        <RegionBulkPanel db={db} ws={ws} />
        <ReengagePanel db={db} ws={ws} nowMs={nowMs} />
      </>
    );
  }
  if (page === "home")
    return <NotNowPanel db={db} ws={ws} zone={zone} nowMs={nowMs} />;
  if (page === "replies") {
    return (
      <>
        <SlotsPanel db={db} ws={ws} zone={zone} nowMs={nowMs} />
        <OooPanel db={db} ws={ws} nowMs={nowMs} />
        <ReferralPanel db={db} ws={ws} nowMs={nowMs} />
      </>
    );
  }
  return <NoShowPanel db={db} ws={ws} zone={zone} nowMs={nowMs} />;
}

function useLoad<T>(
  load: () => Promise<T>,
  initial: T,
): [T, () => Promise<void>] {
  const [data, setData] = useState<T>(initial);
  const reload = useCallback(async () => {
    try {
      setData(await load());
    } catch {
      // A read failure leaves the panel as it was; nothing changed.
    }
  }, [load]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return [data, reload];
}

const dateLabel = (ms: number, zone: string) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(ms);

// ---- Accounts --------------------------------------------------------------------------
function RegionBulkPanel({ db, ws }: { db: Db; ws: string }) {
  const [people, reload] = useLoad(
    useCallback(() => v.loadRegionPeople(db, ws), [db, ws]),
    [] as v.RegionPerson[],
  );
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    message: string;
    skipped: Array<{ name: string; reason: string }>;
  } | null>(null);
  if (people.length === 0 && !result) return null;
  const choose = async (region: string) => {
    setOpen(false);
    if (busy || selected.size === 0) return;
    setBusy(true);
    try {
      const r = await v.bulkRegion(db, ws, [...selected], region);
      setResult({ message: r.message, skipped: r.skipped });
      setSelected(new Set());
      await reload();
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-labelledby="region-bulk-h" className="card">
      <h2 id="region-bulk-h">Where are these people?</h2>
      <p className="wrap">
        Their region decides which notice their email carries. Pick it yourself:
        we never guess it.
      </p>
      {result ? (
        <div className="action-row">
          <button type="button" onClick={() => setResult(null)}>
            Set more regions
          </button>
        </div>
      ) : null}
      {result ? null : (
        <>
          <ul className="plain-list">
            {people.map((p) => (
              <li key={p.id} className="wrap">
                <label>
                  <input
                    type="checkbox"
                    aria-label={`Select ${p.name}`}
                    checked={selected.has(p.id)}
                    onChange={(e) =>
                      setSelected((s) => {
                        const n = new Set(s);
                        if (e.target.checked) n.add(p.id);
                        else n.delete(p.id);
                        return n;
                      })
                    }
                  />{" "}
                  <NameText text={p.name} /> · <NameText text={p.company} />
                </label>
              </li>
            ))}
          </ul>
          <div className="action-row">
            <Button
              contract="REGION.bulk"
              onClick={() => setOpen((o) => !o)}
              ariaExpanded={open}
              ariaControls="region-bulk-list"
              disabled={busy || selected.size === 0}
            >
              Set region ({selected.size})
            </Button>
          </div>
        </>
      )}
      {open ? (
        <ul
          id="region-bulk-list"
          role="listbox"
          aria-label="Region"
          className="plain-list"
        >
          {v.REGION_OPTIONS.map((o) => (
            <li
              key={o.value}
              role="option"
              aria-selected={false}
              tabIndex={0}
              onClick={() => void choose(o.value)}
              onKeyDown={(e) =>
                e.key === "Enter" || e.key === " "
                  ? void choose(o.value)
                  : undefined
              }
            >
              {o.label}
            </li>
          ))}
        </ul>
      ) : null}
      {result ? (
        <div role="status">
          <p className="wrap">{result.message}</p>
          {result.skipped.length ? (
            <>
              <p className="wrap">{result.skipped.length} skipped:</p>
              <ul className="plain-list">
                {result.skipped.map((s) => (
                  <li key={s.name} className="wrap">
                    <NameText text={s.name} />: {s.reason}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function ReengagePanel({
  db,
  ws,
  nowMs,
}: {
  db: Db;
  ws: string;
  nowMs: () => number;
}) {
  const [rows, reload] = useLoad(
    useCallback(() => v.loadEndedAccounts(db, ws), [db, ws]),
    [] as v.EndedAccount[],
  );
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (rows.length === 0 && !msg) return null;
  const go = async (id: string) => {
    if (busy) return;
    setBusy(true);
    try {
      setMsg((await v.reEngageAccount(db, ws, id, nowMs())).message);
      await reload();
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-labelledby="reengage-h" className="card">
      <h2 id="reengage-h">Closed or finished</h2>
      <p className="wrap">
        An account comes back only on a new dated signal at least 90 days after
        it ended, and never if they opted out.
      </p>
      <ul className="plain-list">
        {rows.map((a) => (
          <li key={a.id} className="wrap">
            <NameText text={a.name} /> ·{" "}
            {a.status === "lost" ? "closed lost" : "sequence finished"}{" "}
            <Button
              contract="REENGAGE.add"
              onClick={() => void go(a.id)}
              disabled={busy}
            >
              Re-engage
            </Button>
          </li>
        ))}
      </ul>
      {msg ? (
        <p role="status" className="wrap">
          {msg}
        </p>
      ) : null}
    </section>
  );
}

// ---- Today ---------------------------------------------------------------------------
function NotNowPanel({
  db,
  ws,
  zone,
  nowMs,
}: {
  db: Db;
  ws: string;
  zone: string;
  nowMs: () => number;
}) {
  const [rows, reload] = useLoad(
    useCallback(() => v.loadNotNow(db, ws), [db, ws]),
    [] as v.NotNowTask[],
  );
  const [openId, setOpenId] = useState<string | null>(null);
  const [due, setDue] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  if (rows.length === 0) return null;
  const iso = (ms: number) => {
    const p = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(ms);
    return p;
  };
  const setDueMs = (ms: number) => {
    setDue(ms);
    setText(iso(ms));
  };
  return (
    <section aria-labelledby="notnow-h">
      <h2 id="notnow-h">Follow up later</h2>
      <ul className="plain-list">
        {rows.map((t) => (
          <li key={t.id} className="wrap">
            <Button
              contract="NOTNOW.task"
              ariaExpanded={openId === t.id}
              onClick={() => {
                setMsg(null);
                if (openId === t.id) return setOpenId(null);
                setOpenId(t.id);
                setDueMs(t.dueMs);
              }}
            >
              Follow up with {t.personName}
              {t.company ? ` at ${t.company}` : ""}: {dateLabel(t.dueMs, zone)}
            </Button>
            {openId === t.id ? (
              <div>
                <p className="wrap">
                  They said not now. Pick a date {v.NOT_NOW_DAYS.min}–
                  {v.NOT_NOW_DAYS.max} days after their reply.
                </p>
                <p className="wrap">
                  Re-contact is blocked until then, only on a new signal (once).
                </p>
                <label htmlFor={`notnow-date-${t.id}`}>Follow-up date</label>{" "}
                <input
                  id={`notnow-date-${t.id}`}
                  type="date"
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    const ms = Date.parse(`${e.target.value}T12:00:00Z`);
                    if (Number.isFinite(ms)) setDue(ms);
                  }}
                />
                <div className="action-row">
                  <button
                    type="button"
                    onClick={() => setDueMs((due ?? t.dueMs) + 7 * 86_400_000)}
                  >
                    +1 week
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDueMs(t.startMs + v.NOT_NOW_DAYS.max * 86_400_000)
                    }
                  >
                    {v.NOT_NOW_DAYS.max} days
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void (async () => {
                        const r = await v.saveNotNowDate(
                          db,
                          ws,
                          t.id,
                          due ?? t.dueMs,
                          nowMs(),
                        );
                        setMsg(r.message);
                        await reload();
                      })()
                    }
                  >
                    Save
                  </button>
                </div>
                {msg ? (
                  <p role="status" className="wrap">
                    {msg}
                  </p>
                ) : null}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---- Replies -------------------------------------------------------------------------
function SlotsPanel({
  db,
  ws,
  zone,
  nowMs,
}: {
  db: Db;
  ws: string;
  zone: string;
  nowMs: () => number;
}) {
  const [rows] = useLoad(
    useCallback(() => v.loadSlotDrafts(db, ws), [db, ws]),
    [] as v.SlotDraft[],
  );
  const [openId, setOpenId] = useState<string | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [out, setOut] = useState<{ message: string; lines: string[] } | null>(
    null,
  );
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="slots-h">
      <h2 id="slots-h">Propose 2 times</h2>
      <ul className="plain-list">
        {rows.map((d) => {
          const shown = d.zone ?? zone;
          const unknown = !d.zone;
          return (
            <li key={d.draftId} className="wrap">
              <Button
                contract="SLOTS.pick"
                ariaExpanded={openId === d.draftId}
                onClick={() => {
                  setOpenId(openId === d.draftId ? null : d.draftId);
                  setPicked([]);
                  setOut(null);
                }}
              >
                Pick 2 times for {d.personName}
              </Button>
              {openId === d.draftId ? (
                <div>
                  <p className="wrap">
                    {unknown
                      ? "Their time zone is unknown, so these are in your zone."
                      : "Shown in their time zone."}
                  </p>
                  <div className="action-row">
                    {v.candidateSlots(nowMs(), shown).map((t) => (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={picked.includes(t)}
                        onClick={() =>
                          setPicked((p) =>
                            p.includes(t)
                              ? p.filter((x) => x !== t)
                              : [...p, t].slice(-2),
                          )
                        }
                      >
                        {v.candidateLabel(t, shown, unknown)}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={picked.length !== 2}
                    onClick={() =>
                      void (async () => {
                        const r = await v.useSlots(
                          db,
                          ws,
                          d.draftId,
                          picked,
                          zone,
                          nowMs(),
                        );
                        setOut({ message: r.message, lines: r.lines });
                      })()
                    }
                  >
                    Use these
                  </button>
                  {out ? (
                    <div role="status">
                      <p className="wrap">{out.message}</p>
                      <ul className="plain-list">
                        {out.lines.map((l) => (
                          <li key={l} className="wrap">
                            {l}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function OooPanel({
  db,
  ws,
  nowMs,
}: {
  db: Db;
  ws: string;
  nowMs: () => number;
}) {
  const [rows, reload] = useLoad(
    useCallback(() => v.loadOoo(db, ws), [db, ws]),
    [] as v.OooItem[],
  );
  const [msg, setMsg] = useState<string | null>(null);
  if (rows.length === 0 && !msg) return null;
  return (
    <section aria-labelledby="ooo-h">
      <h2 id="ooo-h">Out of office</h2>
      <ul className="plain-list">
        {rows.map((o) => (
          <li key={o.taskId} className="wrap">
            <NameText text={o.personName} /> is away: paused until{" "}
            {o.pausedUntil ?? "they're back"}.
            {o.delegate ? (
              <>
                {" "}
                Their auto-reply suggests {o.delegate.email} while they&rsquo;re
                away.{" "}
                <Button
                  contract="OOO.delegate"
                  onClick={() =>
                    void (async () => {
                      setMsg(
                        (
                          await v.addDelegate(
                            db,
                            ws,
                            o.taskId,
                            o.delegate!.name,
                            nowMs(),
                          )
                        ).message,
                      );
                      await reload();
                    })()
                  }
                >
                  Add as a contact
                </Button>
              </>
            ) : null}
          </li>
        ))}
      </ul>
      {msg ? (
        <p role="status" className="wrap">
          {msg}
        </p>
      ) : null}
    </section>
  );
}

function ReferralPanel({
  db,
  ws,
  nowMs,
}: {
  db: Db;
  ws: string;
  nowMs: () => number;
}) {
  const [rows, reload] = useLoad(
    useCallback(() => v.loadReferrals(db, ws), [db, ws]),
    [] as v.ReferralItem[],
  );
  const [asked, setAsked] = useState<Record<string, boolean>>({});
  const [msg, setMsg] = useState<string | null>(null);
  if (rows.length === 0 && !msg) return null;
  return (
    <section aria-labelledby="referral-h">
      <h2 id="referral-h">Referrals</h2>
      <ul className="plain-list">
        {rows.map((r) => (
          <li key={r.replyId} className="wrap">
            <NameText text={r.fromName} /> pointed you to {r.email}. Thank them
            and ask if you may mention them.
            <label>
              <input
                type="checkbox"
                checked={!!asked[r.replyId]}
                onChange={(e) =>
                  setAsked((a) => ({ ...a, [r.replyId]: e.target.checked }))
                }
              />{" "}
              I asked their permission
            </label>
            <Button
              contract="REFERRAL.accept"
              onClick={() =>
                void (async () => {
                  setMsg(
                    (
                      await v.addReferral(
                        db,
                        ws,
                        r,
                        !!asked[r.replyId],
                        nowMs(),
                      )
                    ).message,
                  );
                  await reload();
                })()
              }
            >
              Add as a top-priority account
            </Button>
          </li>
        ))}
      </ul>
      {msg ? (
        <p role="status" className="wrap">
          {msg}
        </p>
      ) : null}
    </section>
  );
}

// ---- Meetings ------------------------------------------------------------------------
function NoShowPanel({
  db,
  ws,
  zone,
  nowMs,
}: {
  db: Db;
  ws: string;
  zone: string;
  nowMs: () => number;
}) {
  const [rows, reload] = useLoad(
    useCallback(() => v.loadNoShows(db, ws), [db, ws]),
    [] as v.NoShowItem[],
  );
  const [msg, setMsg] = useState<string | null>(null);
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="noshow-h">
      <h2 id="noshow-h">Missed meetings</h2>
      <ul className="plain-list">
        {rows.map((m) => (
          <li key={m.meetingId} className="wrap">
            <NameText text={m.personName} /> didn&rsquo;t show on{" "}
            {dateLabel(m.startsMs, zone)}.{" "}
            <Button
              contract="NOSHOW.slots"
              onClick={() =>
                void (async () => {
                  setMsg(
                    (await v.offerNewTimes(db, ws, zone, nowMs())).message,
                  );
                  await reload();
                })()
              }
            >
              Offer 2 new times
            </Button>
            {m.draftBody ? <pre className="wrap">{m.draftBody}</pre> : null}
          </li>
        ))}
      </ul>
      {msg ? (
        <p role="status" className="wrap">
          {msg}
        </p>
      ) : null}
    </section>
  );
}
