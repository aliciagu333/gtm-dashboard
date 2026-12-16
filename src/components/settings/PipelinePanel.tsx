"use client";

/**
 * Settings → Pipeline (BP-27, F-S6-08 Should): the slip-flag thresholds the Owner may edit (whole
 * days, our estimate) and "Reset to defaults" for the sales cycle. A save recomputes the flags
 * from the stored deals the next time they are read; deals never change. Also the ICP change a
 * confirmed win/loss answer suggested (WINLOSS.icp): shown filled in, saved only by the Owner's
 * press, through BP-04b's rubric save (a new config version).
 */
import { useCallback, useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { DefaultsEdit } from "@/lib/stage/validate";
import type { EditableSlipKey } from "@/lib/pipeline/slip-settings";
import { Button } from "../ds/Button";
import { FieldError } from "../ds/FieldError";

const FIELDS: Array<{ key: EditableSlipKey; label: string; unit: string }> = [
  { key: "slip_no_meeting_days", label: "No meeting for (days)", unit: "days" },
  { key: "slip_close_date_moves", label: "Close date moved (times)", unit: "times" },
];

export function PipelinePanel({ db, ctx, nowMs, announce }: { db: Db; ctx: ActionContext; nowMs: () => number; announce: (m: string) => void }) {
  const [values, setValues] = useState<Record<EditableSlipKey, string>>({ slip_no_meeting_days: "", slip_close_date_moves: "" });
  const [errors, setErrors] = useState<Partial<Record<EditableSlipKey, string>>>({});

  const load = useCallback(async () => {
    const v = await (await import("@/lib/pipeline/slip-settings")).readSlipThresholds(db, ctx.ws);
    setValues({ slip_no_meeting_days: v.slip_no_meeting_days?.toString() ?? "", slip_close_date_moves: v.slip_close_date_moves?.toString() ?? "" });
  }, [db, ctx.ws]);
  useEffect(() => {
    void load();
  }, [load]);

  const onSave = async () => {
    const m = await import("@/lib/pipeline/slip-settings");
    const next: Partial<Record<EditableSlipKey, string>> = {};
    const out: Partial<Record<EditableSlipKey, number>> = {};
    for (const f of FIELDS) {
      const n = values[f.key].trim() === "" ? Number.NaN : Number(values[f.key]);
      const msg = m.checkSlipValue(f.key, n);
      if (msg) next[f.key] = msg;
      else out[f.key] = n;
    }
    setErrors(next);
    if (Object.keys(next).length) return;
    const r = await m.saveSlipThresholds(db, ctx, { values: out, idempotencyId: `slip:${crypto.randomUUID()}`, nowMs: nowMs() });
    announce(r.ok ? m.SLIP_MESSAGES.saved : r.message);
  };
  const onReset = async () => {
    const m = await import("@/lib/pipeline/slip-settings");
    const r = await m.resetSlipThresholds(db, ctx, { idempotencyId: `slip-reset:${crypto.randomUUID()}`, nowMs: nowMs() });
    setErrors({});
    announce(r.ok ? m.SLIP_MESSAGES.reset : r.message);
    await load();
  };

  return (
    <section aria-labelledby="pipeline-h">
      <h2 id="pipeline-h">Pipeline</h2>
      <p className="wrap muted">When a deal shows as slipping. These are our estimate from your sales cycle; change them to fit how you sell.</p>
      {FIELDS.map((f) => {
        const id = `slip-${f.key}`;
        return (
          <div key={f.key} className="field">
            <label htmlFor={id}>{f.label}</label>
            <input
              id={id}
              type="number"
              inputMode="numeric"
              step={1}
              value={values[f.key]}
              aria-invalid={errors[f.key] ? true : undefined}
              aria-describedby={errors[f.key] ? `${id}-error` : undefined}
              onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
            />
            {errors[f.key] ? <FieldError fieldId={id} message={errors[f.key]!} /> : null}
          </div>
        );
      })}
      <div className="stack">
        <Button contract="SLIP.edit" primary onClick={() => void onSave()}>
          Save slip thresholds
        </Button>
        <Button contract="SLIP.reset" onClick={() => void onReset()}>
          Reset to defaults
        </Button>
      </div>
    </section>
  );
}

/** The ICP change a confirmed win/loss answer suggested, filled in; saved only when the Owner presses Save. */
export function IcpSuggestion({ edit, onSave }: { edit: DefaultsEdit; onSave: (edit: DefaultsEdit) => Promise<{ ok: boolean; message: string }> }) {
  const [done, setDone] = useState(false);
  const label =
    edit.kind === "criterion"
      ? `Criterion ${edit.position}: ${edit.required === true ? "make it required" : edit.required === false ? "make it optional" : edit.label ? `rename to "${edit.label}"` : "change it"}`
      : "A change to your criteria";
  return (
    <section aria-labelledby="icp-suggestion-h" className="card">
      <h2 id="icp-suggestion-h">Suggested change from a win/loss call</h2>
      <p className="wrap">{label}. Nothing changes until you save.</p>
      <Button
        contract="SETTINGS.defaults.save"
        primary
        disabled={done}
        onClick={() =>
          void (async () => {
            const r = await onSave(edit);
            if (r.ok) setDone(true);
          })()
        }
      >
        Save this change
      </Button>
    </section>
  );
}
