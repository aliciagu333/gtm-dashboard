"use client";

/**
 * The account's draft sequence (BP-07; the review deck and full editing are BP-08's). Each step
 * shows its day, channel, subject and status in words; each sentence shows its claim chips, and
 * an "Unverified" fact offers "Keep as is" (DRAFT.ack, Tier 1, audited). "Why this wording"
 * names the fact and the skeleton and links to the run; Regenerate makes a new version (refused
 * over the cost cap with the reason); "Draft anyway" drafts a None-evidence account; a
 * Low-evidence draft offers 2 options. Edits autosave and survive a refresh (UI-56, UI-17).
 * Every string a model or a page wrote renders as plain text (SEC-10).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { E2EConfig } from "@/lib/app/fakes-bridge";
import type { DraftView } from "@/lib/drafts/actions";
import { createAutosave, type Autosave, type AutosaveState } from "@/lib/drafts/autosave";
import { draftEditorState } from "@/lib/drafts/editor";
import { nowMs } from "@/lib/clock";
import { PlainText } from "@/lib/ui/plain-text";
import { Button } from "../ds/Button";
import { StatusLine } from "../ds/StatusLine";

const CHIP_WORDS: Record<string, string> = {
  verified: "Source",
  translated: "Source (translated)",
  stale: "Old source",
  Wrong: "Marked wrong",
  "excerpt not found": "Quote not found on the page",
  proof: "Your proof",
  Unverified: "Unverified",
  "not a source": "Not a source",
};

const SAVE_WORDS: Record<AutosaveState, string> = {
  saved: "All changes saved",
  unsaved: "Unsaved changes",
  saving: "Saving…",
  error: "Couldn't save. Your text is kept; we'll try again.",
};

function stepTitle(d: DraftView): string {
  if (d.channel !== "email") return "LinkedIn: you send";
  return d.emailNo <= 1 ? "First email" : `Follow-up ${d.emailNo - 1}`;
}

interface Ctx {
  db: Db;
  ws: string;
}

function DraftStep({ d, ctx, onChanged, busy, setBusy, lowEvidence }: { d: DraftView; ctx: Ctx; onChanged: () => Promise<void>; busy: boolean; setBusy: (b: boolean) => void; lowEvidence: boolean }) {
  const [text, setText] = useState(d.body);
  const [saveState, setSaveState] = useState<AutosaveState>("saved");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [why, setWhy] = useState<{ line: string; runId: string | null } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const auto = useRef<Autosave | null>(null);

  useEffect(() => {
    const a = createAutosave({
      delayMs: 800,
      onState: setSaveState,
      save: async (value) => {
        const { saveDraftEdit } = await import("@/lib/drafts/actions");
        const r = await saveDraftEdit(ctx.db, { role: "owner", ws: ctx.ws, actorId: null }, { stepId: d.stepId, body: value });
        if (!r.ok) {
          setSaveError(r.message);
          throw new Error(r.message);
        }
        setSaveError(null);
      },
    });
    auto.current = a;
    const leave = (e: BeforeUnloadEvent) => {
      if (a.beforeUnload()) {
        void a.flush();
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", leave);
    return () => {
      window.removeEventListener("beforeunload", leave);
      void a.flush();
    };
  }, [ctx, d.stepId]);

  const ack = async (sentence: number) => {
    setBusy(true);
    try {
      const { ackUnverified } = await import("@/lib/drafts/actions");
      const r = await ackUnverified(ctx.db, { role: "owner", ws: ctx.ws, actorId: null }, { stepId: d.stepId, sentence });
      setMsg(r.ok ? null : r.message);
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

  const toggleWhy = async () => {
    if (why) return setWhy(null);
    const { whyThisWording } = await import("@/lib/drafts/actions");
    setWhy(await whyThisWording(ctx.db, d.stepId));
  };

  const option = async (n: 1 | 2) => {
    setBusy(true);
    try {
      const { chooseOption } = await import("@/lib/drafts/actions");
      const r = await chooseOption(ctx.db, { role: "owner", ws: ctx.ws, actorId: null }, { stepId: d.stepId, option: n });
      setMsg(r.ok ? null : r.message);
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

  const editor = draftEditorState({ stepNo: d.emailNo || 1, text, saved: saveError ? { ok: false, message: saveError } : null });
  const title = stepTitle(d);
  const headId = `step-${d.stepId}`;
  const boxId = `draft-${d.stepId}`;
  return (
    <section className="card" aria-labelledby={headId}>
      <h3 id={headId} className="wrap">
        Day {d.dayOffset} · {title}
        {d.personName ? (
          <span className="muted">
            {" "}
            · <PlainText>{d.personName}</PlainText>
          </span>
        ) : null}
      </h3>
      <p className="muted wrap">
        <span>{d.statusWords}</span>
        {d.subject ? (
          <>
            {" · Subject: "}
            <PlainText>{d.subject}</PlainText>
          </>
        ) : null}
      </p>
      <ol className="plain-list" aria-label={`Sentences in ${title}`}>
        {d.sentences.map((s, i) => (
          <li key={i} className="wrap">
            <PlainText>{s.text}</PlainText>
            {s.chips.map((c, j) => (
              <span key={j} className="src-chip">
                {" "}
                {CHIP_WORDS[c.label] ?? c.label}
              </span>
            ))}
            {d.unverified.includes(i) ? (
              d.acknowledged.includes(i) ? (
                <span className="muted"> · Kept unverified by you</span>
              ) : (
                <>
                  {" "}
                  <Button contract="DRAFT.ack" onClick={() => void ack(i)} disabled={busy} ariaLabel={`Keep as is: sentence ${i + 1} of ${title}`}>
                    Keep as is
                  </Button>
                </>
              )
            ) : null}
          </li>
        ))}
      </ol>
      {d.problems.length ? (
        <ul className="plain-list">
          {d.problems.map((p) => (
            <li key={p.code} className="muted wrap">
              {p.message}
            </li>
          ))}
        </ul>
      ) : null}
      {lowEvidence && d.stepNo === 1 ? (
        <p className="wrap">
          <span className="muted">Two short options: </span>
          {([1, 2] as const).map((n) => (
            <button
              key={n}
              type="button"
              className={d.chosenOption === n ? "btn btn-primary" : "btn"}
              data-contract="DRAFT.option"
              aria-pressed={d.chosenOption === n}
              disabled={busy}
              onClick={() => void option(n)}
            >
              Option {n}
            </button>
          ))}
        </p>
      ) : null}
      <p>
        <Button contract="DRAFT.why" onClick={() => void toggleWhy()} ariaExpanded={!!why} ariaControls={`why-${d.stepId}`}>
          Why this wording
        </Button>
      </p>
      {why ? (
        <p id={`why-${d.stepId}`} className="muted wrap">
          <PlainText>{why.line}</PlainText>
          {why.runId ? <span> (run {why.runId.slice(0, 8)})</span> : null}
        </p>
      ) : null}
      {d.channel === "email" ? (
        <div className="setup-field">
          <label htmlFor={boxId}>Draft: {title}</label>
          <textarea
            id={boxId}
            rows={8}
            value={editor.value}
            onChange={(e) => {
              setText(e.target.value);
              auto.current?.change(e.target.value);
            }}
            onBlur={() => void auto.current?.flush()}
          />
          <span className="muted" role="status">
            {editor.error ?? SAVE_WORDS[saveState]}
          </span>
        </div>
      ) : null}
      {msg ? <StatusLine message={msg} /> : null}
    </section>
  );
}

export function DraftPanel({
  ready,
  getDb,
  getWs,
  getE2E = () => null,
  accountId,
}: {
  ready: boolean;
  getDb: () => Db | null;
  getWs: () => string | null;
  getE2E?: () => E2EConfig | null;
  accountId: string | null;
}) {
  const [data, setData] = useState<{ label: string | null; drafts: DraftView[] } | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const load = useCallback(async () => {
    const db = getDb();
    const ws = getWs();
    if (!db || !ws || !accountId) return;
    const { listAccountDrafts } = await import("@/lib/drafts/actions");
    try {
      setData(await listAccountDrafts(db, ws, accountId));
    } catch {
      setData(null);
    }
  }, [getDb, getWs, accountId]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  const draft = async (kind: "regenerate" | "anyway") => {
    const db = getDb();
    const ws = getWs();
    if (!db || !ws || !accountId) return;
    setBusy(true);
    setStatus(kind === "regenerate" ? "Writing new drafts…" : "Writing a short draft…");
    try {
      const [m, { browserAgentCall }] = await Promise.all([import("@/lib/drafts/actions"), import("./agent-call")]);
      const cfg = getE2E();
      const call = await browserAgentCall(db, ws, {
        e2e: !!cfg,
        getKey: async () => {
          const { KeyStore, idbBackend } = await import("@/lib/ai/keystore");
          return new KeyStore({ backend: idbBackend() }).get();
        },
      });
      const { founderZone } = await import("@/lib/app/cost-view");
      const fn = kind === "regenerate" ? m.regenerate : m.draftAnyway;
      const r = await fn(db, { role: "owner", ws, actorId: null }, { accountId, call: call as never, nowMs: nowMs(), zone: founderZone() });
      setStatus(r.ok ? r.message : r.message);
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (!accountId) return null;
  const ctx = getDb() && getWs() ? { db: getDb()!, ws: getWs()! } : null;
  const drafts = data?.drafts ?? [];
  const lowEvidence = data?.label === "Low evidence";
  return (
    <section aria-labelledby="drafts-title">
      <h2 id="drafts-title">Draft sequence</h2>
      {data === undefined ? <StatusLine message="Loading drafts…" /> : null}
      {data !== undefined && drafts.length === 0 ? (
        <>
          <p className="muted wrap">No drafts yet. Drafts are written once the account has evidence; you can also draft a short version now.</p>
          <Button contract="DRAFT.anyway" onClick={() => void draft("anyway")} disabled={busy || !ready}>
            Draft anyway
          </Button>
        </>
      ) : null}
      {lowEvidence ? (
        <p className="notice wrap" role="status">
          Low evidence: these drafts are short and can&apos;t go to review until Why them and Why now have sources.
        </p>
      ) : null}
      {ctx
        ? drafts.map((d) => <DraftStep key={`${d.stepId}:${d.version}`} d={d} ctx={ctx} onChanged={load} busy={busy} setBusy={setBusy} lowEvidence={lowEvidence} />)
        : null}
      {drafts.length > 0 ? (
        <p>
          <Button contract="DRAFT.regenerate" onClick={() => void draft("regenerate")} disabled={busy || !ready}>
            Regenerate
          </Button>
        </p>
      ) : null}
      {status ? <StatusLine message={status} /> : null}
    </section>
  );
}
