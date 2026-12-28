"use client";

/**
 * Setup step 4, "Step 0" (BP-05a, SCREENS_SPEC §2 step 4, STAGE_PLAYBOOKS §2). What the founder
 * tells the agents before any research runs:
 *  - pre-seed: a hypothesis from the example template and its keep/kill rule (STEP0.preseed.save);
 *  - seed: 3–5 best and 3 lost customers, typed (STEP0.seed.add) or from a CSV (STEP0.import.csv,
 *    STEP0.import.confirm), then the shared facts agent 16 found, confirmed or marked "Not true"
 *    (STEP0.pattern.confirm);
 *  - Series A+: at least 3 closed-won deals, then the pattern.
 * The parent saves through the action wrapper; this screen keeps only what is on the page.
 * Model output (the facts) is shown as plain text and nothing is saved until "Looks right".
 */
import { useEffect, useRef, useState } from "react";
import type { CompanyStage } from "@/lib/contracts/stage-config";
import type { Step0View } from "@/lib/app/step0-view";
import type { CustomerKind } from "@/lib/research/step0-rows";
import { Button } from "../ds/Button";
import { FieldError } from "../ds/FieldError";
import { StatusLine } from "../ds/StatusLine";

export interface HypothesisFields {
  customerType: string;
  problem: string;
  evidence: string;
  keepKillRule: string;
}

export interface ImportPreviewView {
  previewId: string;
  accepted: number;
  rejected: { line: number; reason: string }[];
  /** The first accepted rows, shown as plain text. */
  sample: { name: string; domain: string | null }[];
}

export type Outcome<T = null> = { ok: true; data: T } | { ok: false; message: string };

export interface Step0Handlers {
  saveHypothesis: (h: HypothesisFields) => Promise<Outcome>;
  add: (kind: CustomerKind, nameOrDomain: string) => Promise<Outcome<Step0View>>;
  preview: (kind: CustomerKind, file: File) => Promise<Outcome<ImportPreviewView>>;
  confirmImport: (previewId: string) => Promise<Outcome<{ saved: number; view: Step0View }>>;
  cancelImport: (previewId: string) => Promise<void>;
  findFacts: () => Promise<Outcome<string[]>>;
  confirmFacts: (facts: { text: string; confirmed: boolean }[]) => Promise<Outcome>;
}

const fmt = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const rows = (n: number) => `${fmt(n)} ${n === 1 ? "row" : "rows"}`;
const SHOWN_ROWS = 20;
const SHOWN_REJECTED = 100;

const KIND_WORDS: Record<CustomerKind, { one: string; many: string }> = {
  best: { one: "best customer", many: "best customers" },
  lost: { one: "lost customer", many: "lost customers" },
  won: { one: "closed-won deal", many: "closed-won deals" },
};

type FieldId = keyof HypothesisFields;
const FIELD_ORDER: FieldId[] = ["customerType", "problem", "evidence", "keepKillRule"];
const MISSING: Record<FieldId, string> = {
  customerType: "Say which kind of customer you think has this problem.",
  problem: "Say what problem they have.",
  evidence: "Say what makes you think so.",
  keepKillRule: "Add a keep/kill rule: when will you keep this idea, and when will you rethink it?",
};

// --- pre-seed ----------------------------------------------------------------------------------

function HypothesisForm({ saved, onSave }: { saved: HypothesisFields | null; onSave: Step0Handlers["saveHypothesis"] }) {
  const [values, setValues] = useState<HypothesisFields>(saved ?? { customerType: "", problem: "", evidence: "", keepKillRule: "" });
  const [error, setError] = useState<{ field: FieldId | null; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const refs = {
    customerType: useRef<HTMLInputElement>(null),
    problem: useRef<HTMLInputElement>(null),
    evidence: useRef<HTMLTextAreaElement>(null),
    keepKillRule: useRef<HTMLTextAreaElement>(null),
  };
  const set = (k: FieldId) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [k]: e.target.value }));
  const fieldError = (k: FieldId) => (error?.field === k ? error.message : null);
  const attrs = (k: FieldId) => ({
    id: `h-${k}`,
    value: values[k],
    onChange: set(k),
    "aria-invalid": fieldError(k) ? true : undefined,
    "aria-describedby": fieldError(k) ? `h-${k}-error` : k === "keepKillRule" ? "h-keepKillRule-hint" : undefined,
  });

  const save = async () => {
    const missing = FIELD_ORDER.find((k) => values[k].trim() === "");
    if (missing) {
      setError({ field: missing, message: MISSING[missing] });
      refs[missing].current?.focus();
      return;
    }
    setBusy(true);
    try {
      const r = await onSave(values);
      if (!r.ok) {
        const field = FIELD_ORDER.find((k) => MISSING[k] === r.message) ?? null;
        setError({ field, message: r.message });
        if (field) refs[field].current?.focus();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p className="wrap">Write down who you think has the problem. The agents test this idea before anything else.</p>
      <p className="wrap muted">
        Example: We think a small clinic struggles with paper intake forms because its job posts ask for data entry help. We&rsquo;ll keep
        it if 2 of the first 80 accounts agree to a call; we&rsquo;ll rethink it if none do.
      </p>
      <div className="field">
        <label htmlFor="h-customerType">Customer type</label>
        <input ref={refs.customerType} type="text" {...attrs("customerType")} />
        {fieldError("customerType") ? <FieldError fieldId="h-customerType" message={fieldError("customerType")!} /> : null}
      </div>
      <div className="field">
        <label htmlFor="h-problem">Problem</label>
        <input ref={refs.problem} type="text" {...attrs("problem")} />
        {fieldError("problem") ? <FieldError fieldId="h-problem" message={fieldError("problem")!} /> : null}
      </div>
      <div className="field">
        <label htmlFor="h-evidence">Evidence</label>
        <textarea ref={refs.evidence} className="text-area" rows={3} {...attrs("evidence")} />
        {fieldError("evidence") ? <FieldError fieldId="h-evidence" message={fieldError("evidence")!} /> : null}
      </div>
      <div className="field">
        <label htmlFor="h-keepKillRule">Keep/kill rule</label>
        <p id="h-keepKillRule-hint" className="wrap muted">
          When will you keep this idea, and when will you rethink it? For example: 2 of the first 80 accounts agree to a call.
        </p>
        <textarea ref={refs.keepKillRule} className="text-area" rows={3} {...attrs("keepKillRule")} />
        {fieldError("keepKillRule") ? <FieldError fieldId="h-keepKillRule" message={fieldError("keepKillRule")!} /> : null}
      </div>
      {error && error.field === null ? <p role="alert" className="field-error wrap">{error.message}</p> : null}
      <div className="action-row">
        <Button contract="STEP0.preseed.save" primary onClick={save} disabled={busy}>
          Save
        </Button>
      </div>
    </>
  );
}

// --- seed and Series A+: the customer lists ----------------------------------------------------

function CustomerList({
  kind,
  title,
  intro,
  names,
  onAdd,
}: {
  kind: CustomerKind;
  title: string;
  intro: string;
  names: string[];
  onAdd: (kind: CustomerKind, value: string) => Promise<string | null>;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = `add-${kind}`;
  const add = async () => {
    if (value.trim() === "") {
      setError("Enter the company's name or website.");
      input.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const message = await onAdd(kind, value);
      setError(message);
      if (message) input.current?.focus();
      else setValue("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-labelledby={`${id}-h`} className="step0-list">
      <h3 id={`${id}-h`}>{title}</h3>
      <p className="wrap muted">{intro}</p>
      {names.length ? (
        <ul className="plain-list">
          {names.map((n) => (
            <li key={n} className="wrap">
              {n}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="field">
        <label htmlFor={id}>Name or domain</label>
        <input
          ref={input}
          id={id}
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void add();
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
        />
        {error ? <FieldError fieldId={id} message={error} /> : null}
      </div>
      <div className="action-row">
        <Button contract="STEP0.seed.add" onClick={add} disabled={busy}>
          Add
        </Button>
      </div>
    </section>
  );
}

function ImportCsv({
  stage,
  onPicked,
  busy,
  error,
}: {
  stage: CompanyStage;
  onPicked: (kind: CustomerKind, file: File) => void;
  busy: boolean;
  error: string | null;
}) {
  const [kind, setKind] = useState<CustomerKind>(stage === "series_a_plus" ? "won" : "best");
  return (
    <div className="step0-import">
      {stage === "seed" ? (
        <fieldset className="choice-group" aria-describedby="import-kind-desc">
          <legend>Add the file&rsquo;s companies to</legend>
          <p id="import-kind-desc" className="sr-only">
            Pick the list first, then choose the file.
          </p>
          {(["best", "lost"] as const).map((k) => (
            <div key={k} className="choice">
              <input type="radio" id={`import-kind-${k}`} name="import-kind" value={k} checked={kind === k} onChange={() => setKind(k)} />
              <label htmlFor={`import-kind-${k}`} className="choice-text wrap">
                {k === "best" ? "My best ones" : "The ones I lost"}
              </label>
            </div>
          ))}
        </fieldset>
      ) : null}
      <div className="field">
        <label htmlFor="import-csv">Import CSV</label>
        <p id="import-csv-hint" className="wrap muted">
          A CSV file with a name and a domain column. You see a preview first; nothing is saved until you confirm.
        </p>
        <input
          id="import-csv"
          type="file"
          data-contract="STEP0.import.csv"
          accept=".csv,text/csv"
          disabled={busy}
          aria-describedby={error ? "import-csv-error" : "import-csv-hint"}
          aria-invalid={error ? true : undefined}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) onPicked(kind, f);
          }}
        />
        {error ? <FieldError fieldId="import-csv" message={error} /> : null}
      </div>
    </div>
  );
}

function PreviewPanel({
  preview,
  kind,
  busy,
  onConfirm,
  onCancel,
}: {
  preview: ImportPreviewView;
  kind: CustomerKind;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const more = preview.accepted - preview.sample.length;
  const rejectedMore = preview.rejected.length - SHOWN_REJECTED;
  return (
    <section aria-labelledby="import-preview-h" className="card">
      <h3 id="import-preview-h">Import preview</h3>
      <p className="wrap">
        {rows(preview.accepted)} ready to add as {KIND_WORDS[kind].many}.
      </p>
      {preview.sample.length ? (
        <ul className="plain-list">
          {preview.sample.map((r, i) => (
            <li key={`${i}-${r.name}`} className="wrap">
              <span>{r.name}</span>
              {r.domain && r.domain !== r.name ? <span className="muted"> ({r.domain})</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {more > 0 ? <p className="wrap muted">and {fmt(more)} more</p> : null}
      <p className="wrap">{rows(preview.rejected.length)} rejected.</p>
      {preview.rejected.length ? (
        <ul className="plain-list">
          {preview.rejected.slice(0, SHOWN_REJECTED).map((r) => (
            <li key={r.line} className="wrap">
              Line {fmt(r.line)}: {r.reason}
            </li>
          ))}
        </ul>
      ) : null}
      {rejectedMore > 0 ? <p className="wrap muted">and {fmt(rejectedMore)} more rejected rows</p> : null}
      <div className="action-row">
        <Button contract="STEP0.import.confirm" primary onClick={onConfirm} disabled={busy || preview.accepted === 0}>
          Confirm import
        </Button>
        <Button contract="STEP0.import.confirm" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function FactsPanel({
  stage,
  facts,
  busy,
  error,
  onNotTrue,
  onEdit,
  onConfirm,
}: {
  stage: CompanyStage;
  facts: string[];
  busy: boolean;
  error: string | null;
  onNotTrue: (fact: string) => void;
  onEdit: (fact: string, next: string) => void;
  onConfirm: () => void;
}) {
  const [editing, setEditing] = useState<{ fact: string; draft: string; error: string | null } | null>(null);
  const saveEdit = () => {
    if (!editing) return;
    const next = editing.draft.trim();
    if (!next) return setEditing({ ...editing, error: "Write the fact, or mark it \u201cNot true\u201d." });
    if (next.length > 500) return setEditing({ ...editing, error: "Keep it under 500 characters." });
    onEdit(editing.fact, next);
    setEditing(null);
  };
  const title = stage === "series_a_plus" ? "The pattern we found" : "Shared facts we found";
  return (
    <section aria-labelledby="facts-h" className="card">
      <h3 id="facts-h">{title}</h3>
      <p className="wrap">Check each one. Edit anything that is nearly right, and mark anything that isn&rsquo;t as &ldquo;Not true&rdquo;; the agents only use what you keep.</p>
      <ul className="plain-list" aria-label="Shared facts">
        {facts.map((f, i) =>
          editing?.fact === f ? (
            <li key={`${i}:${f}`} className="step0-fact">
              <input
                id={`fact-edit-${i}`}
                type="text"
                aria-label="Edit fact"
                value={editing.draft}
                aria-invalid={editing.error ? true : undefined}
                aria-describedby={editing.error ? `fact-edit-${i}-error` : undefined}
                onChange={(e) => setEditing({ ...editing, draft: e.target.value, error: null })}
              />
              <Button contract="STEP0.pattern.confirm" onClick={saveEdit} disabled={busy}>
                Save
              </Button>
              <Button contract="STEP0.pattern.confirm" onClick={() => setEditing(null)} disabled={busy}>
                Cancel
              </Button>
              {editing.error ? <FieldError fieldId={`fact-edit-${i}`} message={editing.error} /> : null}
            </li>
          ) : (
            <li key={`${i}:${f}`} className="step0-fact">
              <span className="wrap">{f}</span>
              <Button contract="STEP0.pattern.confirm" onClick={() => setEditing({ fact: f, draft: f, error: null })} disabled={busy || editing !== null}>
                Edit
              </Button>
              <Button contract="STEP0.pattern.confirm" onClick={() => onNotTrue(f)} disabled={busy || editing !== null}>
                Not true
              </Button>
            </li>
          ),
        )}
      </ul>
      {error ? <p role="alert" className="field-error wrap">{error}</p> : null}
      <div className="action-row">
        <Button contract="STEP0.pattern.confirm" primary onClick={onConfirm} disabled={busy || editing !== null || facts.length === 0}>
          Looks right
        </Button>
      </div>
    </section>
  );
}

function ListsStep({ view, handlers }: { view: Step0View; handlers: Step0Handlers }) {
  const stage = view.stage as "seed" | "series_a_plus";
  const [customers, setCustomers] = useState(view.customers);
  const [ready, setReady] = useState(view.ready);
  const [preview, setPreview] = useState<{ kind: CustomerKind; data: ImportPreviewView } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [facts, setFacts] = useState<{ text: string; removed: boolean }[] | null>(null);
  const [finding, setFinding] = useState(false);
  const [factsError, setFactsError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const started = useRef(false);

  const findingLine = stage === "series_a_plus" ? "Looking for the pattern in your closed-won deals…" : "Finding the shared facts in your best customers…";

  const find = async () => {
    if (started.current) return;
    started.current = true;
    setFinding(true);
    setFactsError(null);
    setLog((l) => [...l.filter((x) => x !== findingLine && !x.startsWith(findingLine)), findingLine]);
    try {
      const r = await handlers.findFacts();
      if (r.ok) {
        setFacts(r.data.map((text) => ({ text, removed: false })));
        setLog((l) => l.map((x) => (x === findingLine ? `${findingLine} done.` : x)));
        setStatus(`Found ${r.data.length} to check.`);
      } else {
        started.current = false;
        setLog((l) => l.filter((x) => x !== findingLine));
        setFactsError(r.message);
      }
    } finally {
      setFinding(false);
    }
  };

  // A founder who comes back with a full list gets the facts found again (nothing was saved).
  useEffect(() => {
    if (view.ready && !view.done) void find();
  }, []);

  const apply = (next: Step0View) => {
    setCustomers(next.customers);
    setReady(next.ready);
    if (next.ready) void find();
  };

  const onAdd = async (kind: CustomerKind, value: string): Promise<string | null> => {
    const r = await handlers.add(kind, value);
    if (!r.ok) return r.message;
    setStatus(`Added to ${KIND_WORDS[kind].many}.`);
    apply(r.data);
    return null;
  };

  const onPicked = async (kind: CustomerKind, file: File) => {
    setImportError(null);
    setPreview(null);
    setBusy(true);
    setStatus("Reading the file…");
    try {
      const r = await handlers.preview(kind, file);
      if (!r.ok) {
        setImportError(r.message);
        setStatus("");
        return;
      }
      setPreview({ kind, data: r.data });
      setStatus("Preview ready. Nothing is saved yet.");
    } finally {
      setBusy(false);
    }
  };

  const onConfirm = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const r = await handlers.confirmImport(preview.data.previewId);
      if (!r.ok) {
        setImportError(r.message);
        return;
      }
      const w = KIND_WORDS[preview.kind];
      setPreview(null);
      setLog((l) => [...l, `${fmt(r.data.saved)} ${r.data.saved === 1 ? w.one : w.many} imported.`]);
      apply(r.data.view);
    } finally {
      setBusy(false);
    }
  };

  const onCancel = async () => {
    if (!preview) return;
    await handlers.cancelImport(preview.data.previewId);
    setPreview(null);
    setStatus("Import cancelled. Nothing was saved.");
  };

  const onConfirmFacts = async () => {
    if (!facts) return;
    setBusy(true);
    try {
      const r = await handlers.confirmFacts(facts.map((f) => ({ text: f.text, confirmed: !f.removed })));
      if (!r.ok) setFactsError(r.message);
    } finally {
      setBusy(false);
    }
  };

  const names = (k: CustomerKind) => customers.filter((c) => c.kind === k).map((c) => c.name);
  const shown = facts?.filter((f) => !f.removed).map((f) => f.text) ?? [];

  return (
    <>
      {stage === "seed" ? (
        <>
          <p className="wrap">Add your 3–5 best customers and 3 you lost. The agent looks for what the best ones share, so it can find more like them.</p>
          <CustomerList kind="best" title="Best customers" intro="The ones you would clone if you could." names={names("best")} onAdd={onAdd} />
          <CustomerList kind="lost" title="Customers you lost" intro="Deals you lost or customers who left." names={names("lost")} onAdd={onAdd} />
        </>
      ) : (
        <>
          <p className="wrap">Add at least 3 closed-won deals. The agent shows the pattern they share.</p>
          <CustomerList kind="won" title="Closed-won deals" intro="Type a company, or import your deals below." names={names("won")} onAdd={onAdd} />
        </>
      )}
      <ImportCsv stage={stage} onPicked={(k, f) => void onPicked(k, f)} busy={busy} error={importError} />
      {preview ? (
        <PreviewPanel preview={preview.data} kind={preview.kind} busy={busy} onConfirm={() => void onConfirm()} onCancel={() => void onCancel()} />
      ) : null}
      {log.length ? (
        <ul className="plain-list" aria-label="What happened">
          {log.map((l) => (
            <li key={l} className="wrap">
              {l}
            </li>
          ))}
        </ul>
      ) : null}
      {!ready && !facts ? (
        <p className="wrap muted">
          {stage === "seed" ? "Once you have 3 best and 3 lost, the agent finds what they share." : "Once you have 3 deals, the agent finds the pattern."}
        </p>
      ) : null}
      {factsError && !facts ? <p role="alert" className="field-error wrap">{factsError}</p> : null}
      {facts && !finding ? (
        <FactsPanel
          stage={stage}
          facts={shown}
          busy={busy}
          error={factsError}
          onNotTrue={(f) => setFacts((all) => all?.map((x) => (x.text === f ? { ...x, removed: true } : x)) ?? null)}
          onEdit={(f, next) => setFacts((all) => all?.map((x) => (x.text === f && !x.removed ? { ...x, text: next } : x)) ?? null)}
          onConfirm={() => void onConfirmFacts()}
        />
      ) : null}
      <StatusLine message={status} />
    </>
  );
}

export function Step0Step({ view, handlers }: { view: Step0View; handlers: Step0Handlers }) {
  const heading =
    view.stage === "pre_seed" ? "Step 0: your hypothesis" : view.stage === "seed" ? "Step 0: your customers" : "Step 0: your closed-won deals";
  return (
    <section aria-labelledby="step0-h">
      <h2 id="step0-h" tabIndex={-1}>
        {heading}
      </h2>
      {view.stage === "pre_seed" ? <HypothesisForm saved={view.hypothesis} onSave={handlers.saveHypothesis} /> : <ListsStep view={view} handlers={handlers} />}
    </section>
  );
}
