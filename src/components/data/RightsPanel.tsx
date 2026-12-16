"use client";

/**
 * "Your data" (BP-23, F-S9-05): export everything as a .zip of spreadsheets (DATA.export), delete
 * this workspace (DATA.delete_ws), and log and complete one person's request (DSR.log,
 * DSR.complete). Each asks for a fresh "Sign in with Google" click first when the last one is
 * older than 5 minutes (SEC-45).
 */
import { useCallback, useEffect, useId, useState } from "react";
import type { RightsApi, RightsOutcome } from "@/lib/app/rights-view";
import type { DsrRow } from "@/lib/rights/dsr";
import { FieldError } from "../ds/FieldError";

type Pending = { run: () => Promise<RightsOutcome> } | null;

const dayFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const STATUS: Record<DsrRow["status"], string> = { open: "Open", in_progress: "In progress", done: "Done" };

export function RightsPanel({ api, onStepUp }: { api: RightsApi | null; onStepUp: () => Promise<boolean> }) {
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [wsName, setWsName] = useState("");
  const [typed, setTyped] = useState("");
  const [logging, setLogging] = useState(false);
  const [email, setEmail] = useState("");
  const [type, setType] = useState<"export" | "delete">("export");
  const [rows, setRows] = useState<DsrRow[]>([]);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const nameId = useId();
  const emailId = useId();
  const exportTypeId = useId();
  const deleteTypeId = useId();

  const refresh = useCallback(async () => {
    if (api) setRows(await api.list());
  }, [api]);
  useEffect(() => {
    void refresh();
    if (api) void api.workspaceName().then(setWsName);
  }, [api, refresh]);

  const run = async (fn: () => Promise<RightsOutcome>) => {
    setBusy(true);
    setError(null);
    setStatus("Working…");
    const r = await fn();
    setBusy(false);
    if (r.ok) {
      setPending(null);
      setStatus(r.message);
    } else if (r.needsSignIn) {
      setStatus(null);
      setPending({ run: fn });
    } else {
      setStatus(null);
      setError(r.message);
    }
    await refresh();
  };

  const stepUp = async () => {
    if (!pending) return;
    if (await onStepUp()) await run(pending.run);
  };

  const disabled = !api || busy;
  return (
    <section className="stack">
      <h2 id="rights-h">Export or delete</h2>
      {pending ? (
        <div className="notice stack" role="group" aria-labelledby="stepup-h">
          <p id="stepup-h">To keep your data safe, sign in with Google again first. Then this continues.</p>
          <button type="button" className="btn" onClick={stepUp}>
            Sign in with Google
          </button>
        </div>
      ) : null}

      <h3>Export all data</h3>
      <p className="wrap">One .zip file with a spreadsheet per table. It holds no keys or passwords.</p>
      <button type="button" className="btn" data-contract="DATA.export" disabled={disabled} onClick={() => api && run(() => api.exportAll())}>
        Export all data
      </button>

      <h3>Delete this workspace</h3>
      <p className="wrap">
        Deletes everything here, every backup in your Google Drive and the run log, then signs you out. Only the do-not-email
        list is kept, as hashes, so nobody who opted out is ever contacted again.
      </p>
      <button type="button" className="btn" data-contract="DATA.delete_ws" disabled={!api} aria-expanded={deleting} onClick={() => setDeleting((v) => !v)}>
        Delete this workspace…
      </button>
      {deleting ? (
        <div className="stack">
          <label htmlFor={nameId}>Type the workspace name ({wsName}) to confirm</label>
          <input id={nameId} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          <button type="button" className="btn" disabled={disabled || typed.trim() !== wsName.trim() || !wsName} onClick={() => api && run(() => api.deleteAll(typed))}>
            Delete this workspace
          </button>
        </div>
      ) : null}

      <h3>One person&rsquo;s data</h3>
      <p className="wrap">When someone asks for their data or asks to be forgotten, log it here. You have 30 days.</p>
      <button type="button" className="btn" data-contract="DSR.log" disabled={!api} aria-expanded={logging} onClick={() => setLogging((v) => !v)}>
        Log a request…
      </button>
      {logging ? (
        <div className="stack">
          <label htmlFor={emailId}>Their email address</label>
          <input id={emailId} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
          <fieldset>
            <legend>They asked to</legend>
            <label htmlFor={exportTypeId} className="row">
              <input id={exportTypeId} type="radio" name="dsr-type" checked={type === "export"} onChange={() => setType("export")} />
              Export their data
            </label>
            <label htmlFor={deleteTypeId} className="row">
              <input id={deleteTypeId} type="radio" name="dsr-type" checked={type === "delete"} onChange={() => setType("delete")} />
              Delete their data
            </label>
          </fieldset>
          <button
            type="button"
            className="btn"
            disabled={disabled || !email.trim()}
            onClick={() =>
              api &&
              run(async () => {
                const r = await api.log(email, type);
                if (r.ok) {
                  setLogging(false);
                  setEmail("");
                }
                return r;
              })
            }
          >
            Log the request
          </button>
        </div>
      ) : null}

      {rows.length ? (
        <ul className="stack" aria-label="Requests">
          {rows.map((r) => (
            <li key={r.id} className="stack">
              <span>
                {r.type === "delete" ? "Delete" : "Export"} · {STATUS[r.status]} · due {dayFmt.format(r.dueAtMs)}
              </span>
              {r.status !== "done" ? (
                <>
                  <button type="button" className="btn" data-contract="DSR.complete" disabled={disabled} onClick={() => setConfirmId(r.id)}>
                    {r.type === "delete" ? "Run erasure…" : "Mark done…"}
                  </button>
                  {confirmId === r.id ? (
                    <button
                      type="button"
                      className="btn"
                      disabled={disabled}
                      onClick={() =>
                        api &&
                        run(async () => {
                          const out = await api.complete(r.id);
                          if (out.ok) setConfirmId(null);
                          return out;
                        })
                      }
                    >
                      {r.type === "delete" ? "Confirm: run erasure" : "Confirm: mark done"}
                    </button>
                  ) : null}
                </>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {error ? <FieldError fieldId="rights" message={error} /> : null}
      {status ? (
        <p role="status" className="wrap">
          {status}
        </p>
      ) : null}
    </section>
  );
}
