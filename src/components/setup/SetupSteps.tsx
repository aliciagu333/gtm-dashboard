"use client";

/**
 * BP-04b's setup steps (SCREENS_SPEC §2 steps 3 and 5, plus the sales-cycle question right
 * after step 3). Contracts SETUP.stage.pick, SETUP.cycle.pick, SETUP.pace.save. Each step is a
 * radio group with a visible question, one Continue, and a field message linked to the group
 * when nothing is picked (UI-78). The parent saves through the action wrapper.
 */
import { useRef, useState } from "react";
import type { CompanyStage } from "@/lib/contracts/stage-config";
import { STAGE_DESCRIPTIONS, type SalesCycle, type Traction } from "@/lib/stage/seed";
import { Button } from "../ds/Button";
import { FieldError } from "../ds/FieldError";

interface Choice<T extends string> {
  value: T;
  label: string;
  description?: string;
}

function RadioGroup<T extends string>({
  name,
  legend,
  choices,
  value,
  onChange,
  error,
  firstRef,
}: {
  name: string;
  legend: string;
  choices: Choice<T>[];
  value: T | null;
  onChange: (v: T) => void;
  error: string | null;
  firstRef?: React.RefObject<HTMLInputElement | null>;
}) {
  const errId = `${name}-error`;
  return (
    <fieldset className="choice-group" aria-describedby={error ? errId : undefined}>
      <legend className="sr-only">{legend}</legend>
      {choices.map((c, i) => {
        const id = `${name}-${c.value}`;
        return (
          <div key={c.value} className="choice">
            <input
              ref={i === 0 ? firstRef : undefined}
              type="radio"
              id={id}
              name={name}
              value={c.value}
              checked={value === c.value}
              onChange={() => onChange(c.value)}
              aria-describedby={c.description ? `${id}-desc` : undefined}
              aria-invalid={error ? true : undefined}
            />
            <div className="choice-text">
              <label htmlFor={id} className="wrap">
                {c.label}
              </label>
              {c.description ? (
                <span id={`${id}-desc`} className="choice-desc wrap">
                  {c.description}
                </span>
              ) : null}
            </div>
          </div>
        );
      })}
      {error ? <FieldError fieldId={name} message={error} /> : null}
    </fieldset>
  );
}

const TRACTION_CHOICES: Choice<Traction>[] = [
  { value: "no_customers", label: "No customers yet", description: STAGE_DESCRIPTIONS.pre_seed },
  { value: "customers_1_30", label: "1–30 paying customers", description: STAGE_DESCRIPTIONS.seed },
  { value: "repeatable", label: "Repeatable sales, a team or a Series A", description: STAGE_DESCRIPTIONS.series_a_plus },
];

export function StageStep({ saved, onPick }: { saved: Traction | null; onPick: (t: Traction) => Promise<string | null> }) {
  const [value, setValue] = useState<Traction | null>(saved);
  const [error, setError] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  const submit = async () => {
    if (!value) {
      setError("Pick the one closest to you.");
      first.current?.focus();
      return;
    }
    setError(await onPick(value));
  };
  return (
    <section aria-label="Where you are">
      <h2 id="step-stage-h" tabIndex={-1}>Where you are</h2>
      <p className="wrap">Which is closest to your company today?</p>
      <RadioGroup name="traction" legend="Where you are" choices={TRACTION_CHOICES} value={value} onChange={setValue} error={error} firstRef={first} />
      <p className="wrap muted">This sets your starting playbook. Change it any time.</p>
      <div className="action-row">
        <Button contract="SETUP.stage.pick" primary onClick={submit}>
          Continue
        </Button>
      </div>
    </section>
  );
}

const CYCLE_CHOICES: Choice<SalesCycle>[] = [
  { value: "lt_1m", label: "Under 1 month" },
  { value: "1_3m", label: "1–3 months" },
  { value: "3_6m", label: "3–6 months" },
  { value: "6m_plus", label: "6+ months" },
];

export function CycleStep({ saved, onPick }: { saved: SalesCycle | null; onPick: (c: SalesCycle) => Promise<string | null> }) {
  const [value, setValue] = useState<SalesCycle | null>(saved);
  const [error, setError] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  const submit = async () => {
    if (!value) {
      setError("Pick how long a sale usually takes.");
      first.current?.focus();
      return;
    }
    setError(await onPick(value));
  };
  return (
    <section aria-label="How long does a sale usually take to close?">
      <h2 id="step-cycle-h" tabIndex={-1}>How long does a sale usually take to close?</h2>
      <p className="wrap">From the first email to a signed deal. We use it to spot deals that stall.</p>
      <RadioGroup name="cycle" legend="Sales cycle" choices={CYCLE_CHOICES} value={value} onChange={setValue} error={error} firstRef={first} />
      <div className="action-row">
        <Button contract="SETUP.cycle.pick" primary onClick={submit}>
          Continue
        </Button>
      </div>
    </section>
  );
}

const MINUTE_CHOICES: Choice<"10" | "20" | "30">[] = [
  { value: "10", label: "10 minutes a day" },
  { value: "20", label: "20 minutes a day" },
  { value: "30", label: "30 minutes a day" },
];

export function PaceStep({
  stage,
  saved,
  onSave,
}: {
  stage: CompanyStage | null;
  /** The saved answers; the defaults show only before the first save. */
  saved: { minutes: 10 | 20 | 30 | null; weeklyGoal: number | null };
  onSave: (minutes: 10 | 20 | 30, goal: number) => Promise<string | null>;
}) {
  const [minutes, setMinutes] = useState<"10" | "20" | "30">(() => String(saved.minutes ?? 20) as "10" | "20" | "30");
  const [goal, setGoal] = useState(() => String(saved.weeklyGoal ?? 3));
  const [error, setError] = useState<string | null>(null);
  const goalLabel = stage === "pre_seed" ? "Commitments per month" : "Meetings per week";
  const submit = async () => {
    setError(await onSave(Number(minutes) as 10 | 20 | 30, Number(goal)));
  };
  return (
    <section aria-label="Time and pace">
      <h2 id="step-pace-h" tabIndex={-1}>Time and pace</h2>
      <p className="wrap">How much time can you give this each day?</p>
      <RadioGroup name="minutes" legend="Minutes per day" choices={MINUTE_CHOICES} value={minutes} onChange={setMinutes} error={error} />
      <h3>Emails per day</h3>
      <p className="wrap">Starts at 10 a day and grows to at most 30</p>
      <div className="field">
        <label htmlFor="weekly-goal">{goalLabel}</label>
        <select id="weekly-goal" value={goal} onChange={(e) => setGoal(e.target.value)}>
          {Array.from({ length: 10 }, (_, i) => String(i + 1)).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </div>
      <div className="action-row">
        <Button contract="SETUP.pace.save" primary onClick={submit}>
          Continue
        </Button>
      </div>
    </section>
  );
}
