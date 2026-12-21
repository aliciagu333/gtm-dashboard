"use client";

/**
 * "Report a problem" (BP-09b, contract HELP.report; SEC-52, DB-92). The founder writes what
 * happened, reviews the whole report (version, browser, redacted diagnostics log, their words),
 * then opens a prefilled GitHub issue or copies the text. Nothing is sent by the app. The report
 * library loads on demand (dynamic import) so it stays out of the first-load bundle.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ProblemReport, ReportLinks } from "@/lib/ops/problem-report";
import { Button } from "./Button";

export interface ReportProblemProps {
  /** The open database, if any (the diagnostics log comes from it and the report is saved to it). */
  getDb: () => Db | null;
  getWs: () => string | null;
  version: string;
  /** Names to hide in the report (the founder's own name; prospect names when People exist). */
  redactNames: string[];
}

type Step = "write" | "review";

export function ReportProblem({ getDb, getWs, version, redactNames }: ReportProblemProps) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("write");
  const [description, setDescription] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [report, setReport] = useState<ProblemReport | null>(null);
  const [links, setLinks] = useState<ReportLinks | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const close = useCallback(() => {
    setOpen(false);
    setStep("write");
    setReport(null);
    setLinks(null);
    setStatus(null);
    setFieldError(null);
    openerRef.current?.querySelector("button")?.focus();
  }, []);

  const onReview = useCallback(async () => {
    const lib = await import("@/lib/ops/problem-report");
    const db = getDb();
    let diagnostics: Awaited<ReturnType<typeof import("@/lib/db/diagnostics").readDiagnostics>> = [];
    if (db) {
      try {
        diagnostics = await (await import("@/lib/db/diagnostics")).readDiagnostics(db.raw);
      } catch {
        diagnostics = [];
      }
    }
    // Prospect and company names on this device are stripped too (SEC-52, DB-92).
    const prospects = db ? await lib.knownProspectNames(db) : [];
    const r = lib.buildProblemReport({
      version,
      userAgent: navigator.userAgent,
      diagnostics,
      description,
      redactNames: [...redactNames, ...prospects],
    });
    if (!r.ok) {
      setFieldError(r.message);
      return;
    }
    setFieldError(null);
    setReport(r.report);
    setLinks(lib.reportLinks(r.report));
    setStatus(null);
    setStep("review");
  }, [getDb, version, description, redactNames]);

  const save = useCallback(
    async (via: "issue" | "copy" | "email"): Promise<boolean> => {
      const db = getDb();
      if (!db || !report) return false;
      let ws = getWs();
      if (!ws) {
        const r = await db.query<{ id: string }>("select id from workspaces order by id limit 1");
        ws = r.rows[0]?.id ?? null;
      }
      if (!ws) return false;
      const { saveProblemReport } = await import("@/lib/ops/problem-report");
      const r = await saveProblemReport(db, { role: "owner", ws, actorId: null }, report, { via });
      return r.ok;
    },
    [getDb, getWs, report],
  );

  const onOpenIssue = useCallback(() => {
    if (!links) return;
    // Opened from the click itself so the browser allows it; the founder submits it on GitHub.
    window.open(links.issueUrl, "_blank", "noopener,noreferrer");
    setStatus("GitHub opened in a new tab. Check the report there, then press Submit new issue.");
    void save("issue");
  }, [links, save]);

  const onEmail = useCallback(() => {
    if (!links?.mailUrl) return;
    // The founder's own email app opens with the report filled in; they press Send (D261).
    window.location.href = links.mailUrl;
    setStatus("Your email app opened with the report. Check it, then press Send. If nothing opened, use Copy.");
    void save("email");
  }, [links, save]);

  const onCopy = useCallback(async () => {
    if (!links) return;
    let copied = false;
    try {
      await navigator.clipboard.writeText(links.copyText);
      copied = true;
    } catch {
      copied = false;
    }
    if (!copied) {
      setStatus("Copy didn't work in this browser. Select the report above and copy it yourself.");
      return;
    }
    await save("copy");
    setStatus("Copied. Paste it into a new issue on GitHub, or send it to whoever helps you.");
  }, [links, save]);

  return (
    <>
      <span ref={openerRef}>
        <Button contract="HELP.report" onClick={() => setOpen(true)}>
          Report a problem
        </Button>
      </span>
      <dialog
        ref={dialogRef}
        className="card report-dialog"
        aria-labelledby="report-h"
        onClose={() => {
          if (open) close();
        }}
      >
        <h2 id="report-h">Report a problem</h2>
        {step === "write" ? (
          <div className="stack">
            <p className="wrap">You see the whole report before it leaves. Nothing is sent by the app.</p>
            <label htmlFor="report-what">What happened?</label>
            <textarea
              id="report-what"
              className="report-text"
              rows={5}
              value={description}
              aria-invalid={fieldError ? true : undefined}
              aria-describedby={fieldError ? "report-what-error" : undefined}
              onChange={(e) => setDescription(e.target.value)}
            />
            {fieldError ? (
              <p id="report-what-error" className="field-error" role="alert">
                {fieldError}
              </p>
            ) : null}
            <div className="action-row">
              <Button contract="HELP.report" primary onClick={() => void onReview()}>
                Review report
              </Button>
              <Button contract="HELP.report" onClick={close}>
                Close
              </Button>
            </div>
          </div>
        ) : (
          <div className="stack">
            <p className="wrap">
              Keys, tokens, email addresses and names are removed.
              {links?.mailUrl ? " Email goes only to the person running this beta." : null} GitHub issues are public.
            </p>
            <pre className="report-preview wrap" tabIndex={0} aria-label="Report">
              {report?.text}
            </pre>
            {links?.mailUrl && links.mailTruncated ? (
              <p className="wrap">This report is long, so the email holds a shortened one. Use Copy for all of it.</p>
            ) : links?.truncated ? (
              <p className="wrap">This report is long, so the GitHub link holds a shortened one. Use Copy for all of it.</p>
            ) : null}
            <div className="action-row">
              {links?.mailUrl ? (
                <Button contract="HELP.report" primary onClick={onEmail}>
                  Email it
                </Button>
              ) : null}
              <Button contract="HELP.report" primary={!links?.mailUrl} onClick={onOpenIssue}>
                Open GitHub issue
              </Button>
              <Button contract="HELP.report" onClick={() => void onCopy()}>
                Copy
              </Button>
              <Button contract="HELP.report" onClick={() => setStep("write")}>
                Edit
              </Button>
              <Button contract="HELP.report" onClick={close}>
                Close
              </Button>
            </div>
            {status ? (
              <p role="status" className="notice">
                {status}
              </p>
            ) : null}
          </div>
        )}
      </dialog>
    </>
  );
}
