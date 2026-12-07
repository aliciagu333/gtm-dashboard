"use client";

/**
 * Settings -> Cost (BP-03d, F-S9-02; contracts SETTINGS.cost.cap and SETTINGS.cost.table). The
 * founder sees today's spend against their daily limit, why anything is paused and when it
 * resets, changes the limit, reads the per-day chart (with "View as table"), and sees whether
 * background jobs are alive (JOB-43). Amounts are "our estimate": the founder's Anthropic
 * Console is the bill of record, and we recommend setting a spend limit there too.
 */
import { Button } from "./Button";
import { Chart } from "./Chart";
import { StatusWord } from "./StatusWord";

export interface CostView {
  capUsd: number;
  spentUsd: number;
  message: string | null;
  days: Array<{ day: string; usd: number }>;
  health: Array<{ kind: string; word: "Ready" | "Stalled" | "Stopped"; label: string }>;
}

export interface CostPanelProps {
  view: CostView | null;
  value: string;
  fieldError: string | null;
  status: string | null;
  onChange: (v: string) => void;
  onSave: () => void;
}

const usd = (n: number) => `$${(Math.round(n * 100) / 100).toFixed(2)}`;

function shortDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(
    Date.UTC(y, m - 1, d),
  );
}

export function CostPanel({ view, value, fieldError, status, onChange, onSave }: CostPanelProps) {
  const hasRuns = !!view && view.days.some((d) => d.usd > 0);
  const total = view ? view.days.reduce((s, d) => s + d.usd, 0) : 0;
  return (
    <section aria-labelledby="cost-h">
      <h2 id="cost-h">AI spending</h2>
      {view ? (
        <>
          <p className="wrap">
            Today: {usd(view.spentUsd)} of {usd(view.capUsd)} (our estimate)
          </p>
          <meter
            className="cost-meter"
            min={0}
            max={view.capUsd}
            low={view.capUsd * 0.8}
            high={view.capUsd * 0.99}
            optimum={0}
            value={Math.min(view.spentUsd, view.capUsd)}
            aria-label="AI spending today compared with the limit"
          />
          {view.message ? (
            <p role="status" className="notice wrap">
              {view.message}
            </p>
          ) : null}
        </>
      ) : null}

      <label htmlFor="cost-cap-input">Daily limit (US dollars)</label>
      <input
        id="cost-cap-input"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={fieldError ? true : undefined}
        aria-describedby={fieldError ? "cost-cap-input-error" : "cost-cap-help"}
      />
      {fieldError ? (
        <p id="cost-cap-input-error" className="field-error" role="alert">
          {fieldError}
        </p>
      ) : null}
      <p id="cost-cap-help" className="wrap">
        At 80% of the limit we stop finding new accounts. At the limit we pause research and drafting until midnight.
        Replies, opt-outs and meeting kits always keep running.
      </p>
      <div className="stack">
        <Button contract="SETTINGS.cost.cap" primary onClick={onSave}>
          Save limit
        </Button>
      </div>
      {status ? (
        <p role="status" className="wrap">
          {status}
        </p>
      ) : null}
      <p className="wrap">
        We also recommend a spend limit in your Anthropic Console, so Anthropic itself stops charges even when this
        browser is closed.
      </p>

      <h3>Cost per day</h3>
      {hasRuns && view ? (
        <Chart
          caption="AI cost per day"
          summary={`Last 7 days: ${usd(total)} in total (our estimate).`}
          data={view.days.map((d) => ({ label: shortDay(d.day), value: d.usd }))}
          contract="SETTINGS.cost.table"
          valueHeader="Cost"
          formatValue={usd}
          extraColumn={{ header: "Per meeting", cell: () => "–" }}
        />
      ) : (
        <p className="empty-status">No AI runs yet. Your daily costs will show here.</p>
      )}

      <h3>Background jobs</h3>
      {view && view.health.length ? (
        <ul className="health-line">
          {view.health.map((h) => (
            <li key={h.kind} className="wrap">
              <StatusWord word={h.word} /> {h.label}
            </li>
          ))}
        </ul>
      ) : (
        <p className="wrap">No background jobs have run yet.</p>
      )}
    </section>
  );
}
