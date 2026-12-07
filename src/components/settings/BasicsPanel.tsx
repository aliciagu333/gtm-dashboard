"use client";

/**
 * Settings -> Basics (BP-04b): the stage with a "what will change" preview and switch
 * (SETTINGS.stage.switch / SETTINGS.stage.cancel), plain-language mode (SETTINGS.plain.toggle),
 * and the default editors (SETTINGS.defaults.save): criteria wording, required flags and
 * windows; decision rules (all "our estimate"); the sequence template. Each save makes a new
 * config version and offers Undo. Locked items are shown fixed, with no input. Slip-flag
 * thresholds are not edited here (BP-27, D168). Field checks use the same schema as the action
 * (UI-60); outcomes are announced on the page's one status line.
 */
import { useState } from "react";
import type { CompanyStage } from "@/lib/contracts/stage-config";
import type { ActiveConfig } from "@/lib/stage/config";
import type { DefaultsEdit } from "@/lib/stage/validate";
import type { StageChange } from "@/lib/stage/actions";
import { DEFAULTS_MESSAGES, checkCriterion, checkRule, checkSteps } from "@/lib/stage/validate";
import {
  CHANNELS,
  CHANNEL_NAMES,
  LOCKED,
  LOCKED_RULES,
  RULE_LABELS,
  STAGES,
  STAGE_DESCRIPTIONS,
  STAGE_NAMES,
  type Channel,
} from "@/lib/stage/seed";
import { term, type TermMode } from "@/lib/ui/terms";
import { Button } from "../ds/Button";
import { FieldError } from "../ds/FieldError";

export interface SaveOutcome {
  ok: boolean;
  message: string;
}

export interface BasicsHandlers {
  preview: (to: CompanyStage) => Promise<StageChange[]>;
  switchTo: (to: CompanyStage) => Promise<SaveOutcome>;
  save: (edit: DefaultsEdit) => Promise<SaveOutcome>;
  undo: () => Promise<SaveOutcome>;
  setPlain: (on: boolean) => Promise<SaveOutcome>;
  announce: (message: string) => void;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function BasicsPanel({
  config,
  plain,
  handlers,
}: {
  config: ActiveConfig | null;
  plain: boolean;
  handlers: BasicsHandlers;
}) {
  const mode: TermMode = plain ? "plain" : "default";
  const [canUndo, setCanUndo] = useState(false);
  // Editors keep their drafts across another editor's save; they reset only on Undo or a
  // stage switch (a new stage remounts them), so a save never wipes unsaved typing elsewhere.
  const [resetN, setResetN] = useState(0);
  const save = async (edit: DefaultsEdit) => {
    handlers.announce("Saving…");
    const r = await handlers.save(edit);
    handlers.announce(r.message);
    if (r.ok) setCanUndo(true);
    return r;
  };
  const undo = async () => {
    handlers.announce("Undoing…");
    const r = await handlers.undo();
    handlers.announce(r.message);
    if (r.ok) {
      setCanUndo(false);
      setResetN((n) => n + 1);
    }
  };
  const key = config ? `${config.stage}-${resetN}` : "none";
  return (
    <section aria-labelledby="basics-h">
      <h2 id="basics-h">Basics</h2>
      <StageSection config={config} mode={mode} handlers={handlers} onSwitched={() => setCanUndo(false)} />
      <PlainSwitch plain={plain} handlers={handlers} />
      {config ? (
        <>
          {canUndo ? (
            <div className="action-row">
              <Button contract="SETTINGS.defaults.save" onClick={undo}>
                Undo
              </Button>
            </div>
          ) : null}
          <CriteriaEditor key={`c-${key}`} config={config} onSave={save} />
          <RulesEditor key={`r-${key}`} config={config} onSave={save} />
          <SequenceEditor key={`s-${key}`} config={config} mode={mode} onSave={save} />
        </>
      ) : null}
      <LockedRules />
    </section>
  );
}

// --- Stage -------------------------------------------------------------------------------------

function describe(c: StageChange, mode: TermMode): string {
  const list = (v: unknown) => (Array.isArray(v) && v.length ? v.join(", ") : "none");
  switch (c.area) {
    case "stage":
      return `Stage: ${c.from ? STAGE_NAMES[c.from as CompanyStage] : "not set"} to ${STAGE_NAMES[c.to as CompanyStage]}`;
    case "criteria":
      return "Ideal customer criteria: new wording for this stage";
    case "required":
      return `Required criteria: ${list(c.from)} to ${list(c.to)}`;
    case "windows":
      return "How recent each fact must be: new windows";
    case "sequence":
      return `${cap(term("sequence", mode))}: ${(c.from as unknown[]).length} steps to ${(c.to as unknown[]).length} steps`;
    case "decision_rules":
      return `Decision rules: ${(c.from as unknown[]).length} to ${(c.to as unknown[]).length}, all our estimate`;
    case "budgets":
      return "Research per account: new search and page limits";
  }
}

function StageSection({
  config,
  mode,
  handlers,
  onSwitched,
}: {
  config: ActiveConfig | null;
  mode: TermMode;
  handlers: BasicsHandlers;
  onSwitched: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState<CompanyStage | null>(null);
  const [changes, setChanges] = useState<StageChange[] | null>(null);
  const current = config?.stage ?? null;

  const pick = async (s: CompanyStage) => {
    setTo(s);
    setChanges(s === current ? null : await handlers.preview(s));
  };
  const close = () => {
    setOpen(false);
    setTo(null);
    setChanges(null);
  };
  const doSwitch = async () => {
    if (!to) return;
    handlers.announce("Switching…");
    const r = await handlers.switchTo(to);
    handlers.announce(r.message);
    if (r.ok) {
      close();
      onSwitched();
    }
  };

  return (
    <section aria-labelledby="stage-h">
      <h3 id="stage-h">Stage</h3>
      <p>
        <span className="chip stage-chip">{current ? STAGE_NAMES[current] : "Not set"}</span>
      </p>
      {current ? <p className="wrap muted">{STAGE_DESCRIPTIONS[current]}</p> : <p className="wrap">Finish setup to pick a stage.</p>}
      {!open ? (
        <div className="action-row">
          <Button contract="SETTINGS.stage.switch" onClick={() => setOpen(true)}>
            Change stage
          </Button>
        </div>
      ) : (
        <>
          <fieldset className="choice-group">
            <legend>Pick your stage</legend>
            {STAGES.map((s) => (
              <div key={s} className="choice">
                <input
                  type="radio"
                  id={`switch-${s}`}
                  name="switch-stage"
                  checked={(to ?? current) === s}
                  onChange={() => pick(s)}
                  aria-describedby={`switch-${s}-desc`}
                  data-contract="SETTINGS.stage.switch"
                />
                <div className="choice-text">
                  <label htmlFor={`switch-${s}`}>{STAGE_NAMES[s]}</label>
                  <span id={`switch-${s}-desc`} className="choice-desc wrap">
                    {STAGE_DESCRIPTIONS[s]}
                  </span>
                </div>
              </div>
            ))}
          </fieldset>
          {changes ? (
            <section className="card" aria-labelledby="preview-h">
              <h4 id="preview-h">What will change</h4>
              <ul className="plain-list">
                {changes.map((c) => (
                  <li key={c.area} className="wrap">
                    {describe(c, mode)}
                  </li>
                ))}
                <li className="wrap">
                  Approved {term("sequence", mode)} keep running with the text you approved. Your history is kept.
                </li>
              </ul>
            </section>
          ) : null}
          <div className="action-row">
            {changes ? (
              <Button contract="SETTINGS.stage.switch" primary onClick={doSwitch}>
                Switch
              </Button>
            ) : null}
            <Button contract="SETTINGS.stage.cancel" onClick={close}>
              Cancel
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

// --- Plain language ----------------------------------------------------------------------------

function PlainSwitch({ plain, handlers }: { plain: boolean; handlers: BasicsHandlers }) {
  const toggle = async () => {
    handlers.announce("Saving…");
    const r = await handlers.setPlain(!plain);
    handlers.announce(r.message);
  };
  return (
    <section aria-labelledby="plain-h">
      <h3 id="plain-h">Words</h3>
      <div className="action-row">
        <button type="button" role="switch" aria-checked={plain} className="btn switch" data-contract="SETTINGS.plain.toggle" onClick={toggle}>
          <span className="switch-track" aria-hidden="true">
            <span className="switch-thumb" />
          </span>
          Plain language
        </button>
      </div>
      <p className="wrap muted">Uses everyday words instead of sales terms on every screen.</p>
    </section>
  );
}

// --- Criteria ----------------------------------------------------------------------------------

interface CritDraft {
  label: string;
  required: boolean;
  days: string;
}

const toInt = (s: string): number => (/^\s*\d+\s*$/.test(s) ? Number(s) : Number.NaN);

function CriteriaEditor({ config, onSave }: { config: ActiveConfig; onSave: (e: DefaultsEdit) => Promise<SaveOutcome> }) {
  const [drafts, setDrafts] = useState<CritDraft[]>(
    config.criteria.map((c) => ({ label: c.label, required: c.required, days: String(c.freshnessDays) })),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (i: number, patch: Partial<CritDraft>) => setDrafts((d) => d.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const submit = async () => {
    const errs: Record<string, string> = {};
    const items = [];
    for (const [i, c] of config.criteria.entries()) {
      const d = drafts[i];
      const edit = { position: c.position, label: d.label, required: d.required, freshnessDays: toInt(d.days) };
      const verdict = checkCriterion(edit);
      if (verdict !== true) {
        errs[verdict === DEFAULTS_MESSAGES.window ? `crit-${c.position}-days` : `crit-${c.position}-label`] = verdict;
        continue;
      }
      if (edit.label.trim() !== c.label || edit.required !== c.required || edit.freshnessDays !== c.freshnessDays) items.push(edit);
    }
    setErrors(errs);
    const firstBad = Object.keys(errs)[0];
    if (firstBad) {
      document.getElementById(firstBad)?.focus();
      return;
    }
    if (items.length === 0) return;
    await onSave({ kind: "criteria", items });
  };

  return (
    <section aria-labelledby="crit-h">
      <h3 id="crit-h">Ideal customer criteria</h3>
      <p className="wrap muted">An account meets a criterion only with a dated source inside its window.</p>
      <ol className="editor-list">
        {config.criteria.map((c, i) => {
          const labelId = `crit-${c.position}-label`;
          const daysId = `crit-${c.position}-days`;
          const reqId = `crit-${c.position}-req`;
          return (
            <li key={c.position} className="editor-row">
              <div className="field">
                <label htmlFor={labelId}>
                  <span className="sr-only">Criterion {c.position} </span>wording
                </label>
                <input
                  id={labelId}
                  value={drafts[i].label}
                  onChange={(e) => set(i, { label: e.target.value })}
                  aria-invalid={errors[labelId] ? true : undefined}
                  aria-describedby={errors[labelId] ? `${labelId}-error` : undefined}
                />
                {errors[labelId] ? <FieldError fieldId={labelId} message={errors[labelId]} /> : null}
              </div>
              <div className="field field-inline">
                <input id={reqId} type="checkbox" checked={drafts[i].required} onChange={(e) => set(i, { required: e.target.checked })} />
                <label htmlFor={reqId}>
                  <span className="sr-only">Criterion {c.position} </span>required
                </label>
              </div>
              <div className="field">
                <label htmlFor={daysId}>
                  <span className="sr-only">Criterion {c.position} </span>window in days
                </label>
                <input
                  id={daysId}
                  type="number"
                  min={1}
                  inputMode="numeric"
                  className="num-input"
                  value={drafts[i].days}
                  onChange={(e) => set(i, { days: e.target.value })}
                  aria-invalid={errors[daysId] ? true : undefined}
                  aria-describedby={errors[daysId] ? `${daysId}-error` : undefined}
                />
                {errors[daysId] ? <FieldError fieldId={daysId} message={errors[daysId]} /> : null}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="action-row">
        <Button contract="SETTINGS.defaults.save" primary onClick={submit}>
          Save
        </Button>
      </div>
    </section>
  );
}

// --- Decision rules ----------------------------------------------------------------------------

function RulesEditor({ config, onSave }: { config: ActiveConfig; onSave: (e: DefaultsEdit) => Promise<SaveOutcome> }) {
  const keys = Object.keys(config.decisionRules);
  const [values, setValues] = useState<Record<string, string>>(
    Object.fromEntries(keys.map((k) => [k, String(config.decisionRules[k].value)])),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async () => {
    const errs: Record<string, string> = {};
    const changed: Record<string, number> = {};
    for (const k of keys) {
      const v = values[k].trim() === "" ? Number.NaN : Number(values[k]);
      const verdict = checkRule(config, k, v);
      if (verdict !== true) errs[`rule-${k}`] = verdict;
      else if (v !== config.decisionRules[k].value) changed[k] = v;
    }
    setErrors(errs);
    const firstBad = Object.keys(errs)[0];
    if (firstBad) {
      document.getElementById(firstBad)?.focus();
      return;
    }
    if (Object.keys(changed).length === 0) return;
    await onSave({ kind: "rules", values: changed });
  };

  return (
    <section aria-labelledby="rules-h">
      <h3 id="rules-h">Decision rules</h3>
      <p className="wrap muted">Each number is our estimate. Change any of them to fit how you sell.</p>
      <ul className="editor-list">
        {keys.map((k) => {
          const id = `rule-${k}`;
          return (
            <li key={k} className="editor-row">
              <div className="field">
                <label htmlFor={id} className="wrap">
                  {RULE_LABELS[k] ?? k}
                </label>
                <input
                  id={id}
                  type="number"
                  min={0}
                  className="num-input"
                  value={values[k]}
                  onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))}
                  aria-invalid={errors[id] ? true : undefined}
                  aria-describedby={errors[id] ? `${id}-error` : `${id}-est`}
                />
                <span id={`${id}-est`} className="muted">
                  {config.decisionRules[k].isJudgment ? "Our estimate" : "From your data"}
                </span>
                {errors[id] ? <FieldError fieldId={id} message={errors[id]} /> : null}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="action-row">
        <Button contract="SETTINGS.defaults.save" primary onClick={submit}>
          Save
        </Button>
      </div>
    </section>
  );
}

// --- Sequence template -------------------------------------------------------------------------

interface StepDraft {
  day: string;
  channel: Channel;
  optional: boolean;
}

function SequenceEditor({
  config,
  mode,
  onSave,
}: {
  config: ActiveConfig;
  mode: TermMode;
  onSave: (e: DefaultsEdit) => Promise<SaveOutcome>;
}) {
  const tpl = config.sequenceTemplate;
  const [steps, setSteps] = useState<StepDraft[]>(tpl.steps.map((s) => ({ day: String(s.day), channel: s.channel, optional: !!s.optional })));
  const [error, setError] = useState<string | null>(null);
  const set = (i: number, patch: Partial<StepDraft>) => setSteps((d) => d.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const submit = async () => {
    const parsed = steps.map((s) => ({ day: toInt(s.day), channel: s.channel, ...(s.optional ? { optional: true } : {}) }));
    const verdict = checkSteps(parsed);
    if (verdict !== true) {
      setError(verdict);
      document.getElementById("seq-step-1-day")?.focus();
      return;
    }
    setError(null);
    const same = JSON.stringify(parsed) === JSON.stringify(tpl.steps.map((s) => ({ day: s.day, channel: s.channel, ...(s.optional ? { optional: true } : {}) })));
    if (same) return;
    await onSave({ kind: "sequence", steps: parsed });
  };

  const word = term("sequence", mode);
  return (
    <section aria-labelledby="seq-h">
      <h3 id="seq-h">{cap(word)} template</h3>
      {tpl.contacts ? (
        <p className="wrap muted">
          {tpl.contacts.min} to {tpl.contacts.max} people per account, with staggered starts.
        </p>
      ) : null}
      <ol className="editor-list">
        {steps.map((s, i) => {
          const n = i + 1;
          return (
            <li key={n} className="editor-row">
              <div className="field">
                <label htmlFor={`seq-step-${n}-day`}>
                  <span className="sr-only">Step {n} </span>day
                </label>
                <input
                  id={`seq-step-${n}-day`}
                  type="number"
                  min={0}
                  className="num-input"
                  value={s.day}
                  onChange={(e) => set(i, { day: e.target.value })}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? "seq-error" : undefined}
                />
              </div>
              <div className="field">
                <label htmlFor={`seq-step-${n}-channel`}>
                  <span className="sr-only">Step {n} </span>channel
                </label>
                <select id={`seq-step-${n}-channel`} value={s.channel} onChange={(e) => set(i, { channel: e.target.value as Channel })}>
                  {CHANNELS.map((c) => (
                    <option key={c} value={c}>
                      {CHANNEL_NAMES[c]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field field-inline">
                <input id={`seq-step-${n}-optional`} type="checkbox" checked={s.optional} onChange={(e) => set(i, { optional: e.target.checked })} />
                <label htmlFor={`seq-step-${n}-optional`}>
                  <span className="sr-only">Step {n} </span>optional
                </label>
              </div>
            </li>
          );
        })}
      </ol>
      {error ? <FieldError fieldId="seq" message={error} /> : null}
      <p className="wrap muted">You approve each account&rsquo;s {word} once before anything sends.</p>
      <div className="action-row">
        <Button contract="SETTINGS.defaults.save" primary onClick={submit}>
          Save
        </Button>
      </div>
    </section>
  );
}

// --- Locked ------------------------------------------------------------------------------------

function LockedRules() {
  return (
    <section aria-labelledby="locked-h">
      <h3 id="locked-h">Fixed rules</h3>
      <p className="wrap muted">These stay the same at every stage and can&rsquo;t be changed.</p>
      <dl className="locked-list">
        {Object.entries(LOCKED).map(([area, text]) => (
          <div key={area} className="locked-row">
            <dt>{area}</dt>
            <dd className="wrap">{text}</dd>
          </div>
        ))}
        {Object.entries(LOCKED_RULES).map(([k, r]) => (
          <div key={k} className="locked-row">
            <dt className="wrap">{r.label}</dt>
            <dd className="num">{r.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
