"use client";

/**
 * BP-25 part 2 on the account page.
 *  - What argues against (F-S2-21, D583): DISCONF.set (the founder writes it, or picks a
 *    disconfirming card) and DISCONF.none ("None found", with a note unless research logged its 2
 *    counter-evidence searches). Until one is saved the card says "One more answer needed" and the
 *    database holds the account out of review and approval.
 *  - Buying group (F-S2-05, Series A+ only): GROUP.view lists the roles BP-06's contact finder
 *    found, each with its source, and names the missing ones. Read-only.
 */
import { useCallback, useEffect, useId, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { AgainstView } from "@/lib/accounts/disconfirm";
import type { BuyingGroup } from "@/lib/accounts/buying-group";
import { Button } from "../ds/Button";
import { NameText } from "../ds/NameText";

const owner = (ws: string) => ({ role: "owner" as const, ws, actorId: null });
const key = (label: string) => `${label}:${crypto.randomUUID()}`;
/** Only before approval: an approved or sending account keeps its card as it was (D583 upgrade). */
const BEFORE_APPROVAL = new Set(["universe", "watch", "queued", "awaiting_owner"]);

const linkText = (url: string): string => {
  try {
    const u = new URL(url);
    return `${u.hostname}${u.pathname === "/" ? "" : u.pathname}`;
  } catch {
    return url;
  }
};

export function WhatArguesAgainst({ db, ws, accountId, nowMs }: { db: Db; ws: string; accountId: string; nowMs: () => number }) {
  const [v, setV] = useState<AgainstView | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [open, setOpen] = useState<"set" | "none" | null>(null);
  const [text, setText] = useState("");
  const [pick, setPick] = useState<string>("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const id = useId();

  const load = useCallback(async () => {
    const m = await import("@/lib/accounts/disconfirm");
    const a = await db.query<{ status: string }>("select status from accounts where id::text = $1 and workspace_id = $2", [accountId, ws]);
    setStatus(a.rows[0]?.status ?? null);
    setV(a.rows[0] ? await m.readAgainst(db, ws, accountId) : null);
  }, [db, ws, accountId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!v || !status) return null;
  const editable = BEFORE_APPROVAL.has(status);

  function toggle(which: "set" | "none") {
    setErr(null);
    setMsg(null);
    setOpen((o) => (o === which ? null : which));
  }

  async function onSaveAgainst() {
    setErr(null);
    const m = await import("@/lib/accounts/disconfirm");
    const r = pick
      ? await m.setAgainst(db, owner(ws), { accountId, claimId: pick, idempotencyId: key("against") })
      : await m.writeAgainst(db, owner(ws), { accountId, text, idempotencyId: key("against"), nowMs: nowMs() });
    if (!r.ok) {
      setErr(r.message);
      return;
    }
    setOpen(null);
    setText("");
    setPick("");
    setMsg(r.data?.message ?? null);
    await load();
  }

  async function onSaveNone() {
    setErr(null);
    const m = await import("@/lib/accounts/disconfirm");
    const r = await m.markNoneFound(db, owner(ws), { accountId, note, idempotencyId: key("none") });
    if (!r.ok) {
      setErr(r.message);
      return;
    }
    setOpen(null);
    setNote("");
    setMsg(r.data?.message ?? null);
    await load();
  }

  const errorLine = err ? (
    <p id={`${id}-err`} className="field-error" role="alert">
      {err}
    </p>
  ) : null;

  return (
    <section aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>What argues against</h2>
      {v.claim ? (
        <p className="wrap">
          <NameText text={v.claim.quote ?? ""} />
          {v.claim.url && !v.claim.url.includes("founder-input.invalid") ? (
            <>
              {" "}
              <a href={v.claim.url} rel="noreferrer noopener" target="_blank">
                {linkText(v.claim.url)}
              </a>
            </>
          ) : (
            " (your note)"
          )}
        </p>
      ) : v.noneFound ? (
        <p className="wrap">None found{v.note ? <>: <NameText text={v.note} /></> : null}</p>
      ) : (
        <p className="notice wrap">{v.needed}</p>
      )}
      {editable ? (
        <div className="stack">
          <Button contract="DISCONF.set" ariaExpanded={open === "set"} onClick={() => toggle("set")}>
            {v.claim ? "Change what argues against" : "Add what argues against"}
          </Button>
          <Button contract="DISCONF.none" ariaExpanded={open === "none"} onClick={() => toggle("none")}>
            None found
          </Button>
        </div>
      ) : null}
      {open === "set" ? (
        <fieldset className="setup-field">
          <legend>What argues against this account?</legend>
          {v.candidates.length > 0 ? (
            <>
              {v.candidates.map((c) => (
                <label key={c.id}>
                  <input type="radio" name={`${id}-pick`} checked={pick === c.id} onChange={() => setPick(c.id)} /> <NameText text={c.quote ?? ""} />
                </label>
              ))}
              <label>
                <input type="radio" name={`${id}-pick`} checked={pick === ""} onChange={() => setPick("")} /> Write it myself
              </label>
            </>
          ) : null}
          {pick === "" ? (
            <>
              <label htmlFor={`${id}-text`}>What argues against</label>
              <textarea
                id={`${id}-text`}
                rows={3}
                value={text}
                onChange={(e) => setText(e.target.value)}
                aria-invalid={err ? true : undefined}
                aria-describedby={err ? `${id}-err` : undefined}
              />
            </>
          ) : null}
          {errorLine}
          <Button contract="DISCONF.set.save" primary onClick={() => void onSaveAgainst()}>
            Save
          </Button>
        </fieldset>
      ) : null}
      {open === "none" ? (
        <fieldset className="setup-field">
          <legend>Nothing argues against this account</legend>
          <p className="wrap">
            {v.noneFoundWithoutNote
              ? `Research ran ${v.counterSearches} searches for evidence against it. A note is optional.`
              : "Research hasn't searched for evidence against it yet, so add a note saying what you checked."}
          </p>
          <label htmlFor={`${id}-note`}>Note</label>
          <textarea
            id={`${id}-note`}
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            aria-invalid={err ? true : undefined}
            aria-describedby={err ? `${id}-err` : undefined}
          />
          {errorLine}
          <Button contract="DISCONF.none.save" primary onClick={() => void onSaveNone()}>
            Save
          </Button>
        </fieldset>
      ) : null}
      {msg ? (
        <p role="status" className="notice wrap">
          {msg}
        </p>
      ) : null}
    </section>
  );
}

export function BuyingGroupSection({ db, ws, accountId }: { db: Db; ws: string; accountId: string }) {
  const [g, setG] = useState<BuyingGroup | null>(null);
  const [open, setOpen] = useState(false);
  const id = useId();

  useEffect(() => {
    let live = true;
    void (async () => {
      const m = await import("@/lib/accounts/buying-group");
      const r = await m.readBuyingGroup(db, ws, accountId);
      if (live) setG(r);
    })();
    return () => {
      live = false;
    };
  }, [db, ws, accountId]);

  if (!g || !g.shown) return null;
  return (
    <section aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Buying group</h2>
      <Button contract="GROUP.view" ariaExpanded={open} ariaControls={`${id}-list`} onClick={() => setOpen((o) => !o)}>
        {open ? "Hide the buying group" : `Show the buying group (${g.roles.length} found)`}
      </Button>
      {open ? (
        <div id={`${id}-list`}>
          {g.roles.length > 0 ? (
            <ul>
              {g.roles.map((r) => (
                <li key={r.role} className="wrap">
                  {roleLabel(r.role)}: <NameText text={r.name} />
                  {r.title ? (
                    <>
                      , <NameText text={r.title} />
                    </>
                  ) : null}{" "}
                  <a href={r.sourceUrl} rel="noreferrer noopener" target="_blank">
                    {linkText(r.sourceUrl)}
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="wrap">No one found yet.</p>
          )}
          {g.text ? <p className="notice wrap">{g.text}</p> : g.missing.length > 0 ? <p className="wrap">Not found yet: {g.missing.map((m) => roleLabel(m).toLowerCase()).join(", ")}.</p> : null}
        </div>
      ) : null}
    </section>
  );
}

const LABELS: Record<string, string> = {
  champion: "Champion",
  economic_buyer: "Economic buyer",
  user_lead: "User lead",
  technical_evaluator: "Technical evaluator",
  executive_sponsor: "Executive sponsor",
};
const roleLabel = (r: string): string => LABELS[r] ?? r.replace(/_/g, " ");
