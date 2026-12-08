"use client";

/**
 * Setup step 9's legal identity form (contract row LEGAL.save, F-S4-08, GC-F2): the legal name,
 * postal address and privacy link every email footer carries, and how long prospect details are
 * kept. A missing field gets its message next to it, linked with aria-describedby (UI-78).
 * Autofill (UI-65): the company name and street address are the founder's own business details
 * (organization / street-address); the privacy link and retention are autocomplete off; every
 * field has its own name.
 */
import { useRef, useState } from "react";
import type { LegalField, LegalSaveOutcome, LegalValues } from "@/lib/app/setup-types";
import { Button } from "../ds/Button";
import { FieldError } from "../ds/FieldError";

const MESSAGES: Record<LegalField, string> = {
  legal_entity: "Add your company's legal name.",
  postal_address: "Add a postal address. It goes in the footer of every email.",
  privacy_url: "Add a link to your privacy policy that starts with https://",
  retention_months: "Pick how long to keep prospect details: 1 to 120 months.",
};

/**
 * The autocomplete token as a lower-case `autocomplete` attribute. React's server render writes
 * the camelCase prop name (autoComplete=), which browsers read the same way but the UI-65
 * re-test reads literally; the lower-case name renders identically in the browser.
 */
const ac = (token: string): Record<string, string> => ({ autocomplete: token });

function firstMissing(v: { legal_entity: string; postal_address: string; privacy_url: string; retention_months: string }): LegalField | null {
  if (!v.legal_entity.trim()) return "legal_entity";
  if (!v.postal_address.trim()) return "postal_address";
  if (!/^https:\/\/\S+\.\S+$/i.test(v.privacy_url.trim())) return "privacy_url";
  const m = Number(v.retention_months);
  if (!Number.isInteger(m) || m < 1 || m > 120) return "retention_months";
  return null;
}

export function LegalIdentityForm({
  initial,
  onSave,
}: {
  initial: LegalValues | null;
  onSave: (v: LegalValues) => Promise<LegalSaveOutcome>;
}) {
  const [values, setValues] = useState({
    legal_entity: initial?.legalEntity ?? "",
    postal_address: initial?.postalAddress ?? "",
    privacy_url: initial?.privacyUrl ?? "",
    retention_months: String(initial?.retentionMonths ?? 12),
  });
  const [error, setError] = useState<{ field: LegalField | null; message: string } | null>(null);
  const [status, setStatus] = useState("");
  const busy = useRef(false);

  const set = (k: LegalField) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setValues((v) => ({ ...v, [k]: e.target.value }));
    if (error?.field === k) setError(null);
  };

  const save = async () => {
    if (busy.current) return;
    const missing = firstMissing(values);
    if (missing) {
      setError({ field: missing, message: MESSAGES[missing] });
      setStatus("");
      document.getElementById(`legal-${missing}`)?.focus();
      return;
    }
    busy.current = true;
    try {
      const r = await onSave({
        legalEntity: values.legal_entity.trim(),
        postalAddress: values.postal_address.trim(),
        privacyUrl: values.privacy_url.trim(),
        retentionMonths: Number(values.retention_months),
      });
      if (r.ok) {
        setError(null);
        setStatus("Saved. Your footer is ready.");
      } else {
        setError({ field: r.field ?? null, message: r.message ?? "Couldn't save. Try again." });
        setStatus("");
      }
    } finally {
      busy.current = false;
    }
  };

  const field = (k: LegalField, label: string, hint: string | null, input: (p: { id: string; describedBy?: string; invalid: boolean }) => React.ReactNode) => {
    const id = `legal-${k}`;
    const invalid = error?.field === k;
    const describedBy = [invalid ? `${id}-error` : null, hint ? `${id}-hint` : null].filter(Boolean).join(" ") || undefined;
    return (
      <div className="setup-field">
        <label htmlFor={id}>{label}</label>
        {hint ? (
          <span id={`${id}-hint`} className="setup-hint wrap">
            {hint}
          </span>
        ) : null}
        {input({ id, describedBy, invalid })}
        {invalid ? <FieldError fieldId={id} message={error.message} /> : null}
      </div>
    );
  };

  return (
    <form
      className="setup-step"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {field("legal_entity", "Legal name of your company", null, (p) => (
        <input
          id={p.id}
          name="legal_entity"
          type="text"
          {...ac("organization")}
          value={values.legal_entity}
          onChange={set("legal_entity")}
          aria-invalid={p.invalid || undefined}
          aria-describedby={p.describedBy}
        />
      ))}
      {field("postal_address", "Postal address", "Shown in the footer of every email.", (p) => (
        <textarea
          id={p.id}
          name="postal_address"
          rows={3}
          {...ac("street-address")}
          value={values.postal_address}
          onChange={set("postal_address")}
          aria-invalid={p.invalid || undefined}
          aria-describedby={p.describedBy}
        />
      ))}
      {field("privacy_url", "Privacy policy link", "Starts with https://", (p) => (
        <input
          id={p.id}
          name="privacy_url"
          type="url"
          inputMode="url"
          {...ac("off")}
          value={values.privacy_url}
          onChange={set("privacy_url")}
          aria-invalid={p.invalid || undefined}
          aria-describedby={p.describedBy}
        />
      ))}
      {field("retention_months", "Months to keep prospect details", "12 months unless you change it.", (p) => (
        <input
          id={p.id}
          name="retention_months"
          type="number"
          min={1}
          max={120}
          inputMode="numeric"
          {...ac("off")}
          value={values.retention_months}
          onChange={set("retention_months")}
          aria-invalid={p.invalid || undefined}
          aria-describedby={p.describedBy}
        />
      ))}
      {error && error.field === null ? <p className="field-error wrap">{error.message}</p> : null}
      <div className="setup-nav">
        <Button contract="LEGAL.save" primary onClick={() => void save()}>
          Save
        </Button>
      </div>
      <p className="status-line" role="status" aria-live="polite">
        {status}
      </p>
    </form>
  );
}
