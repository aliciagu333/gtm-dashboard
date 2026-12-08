"use client";

/**
 * Settings -> Sign-in (BP-31, F-S8-11, D640): "Only allow accounts from {domain}" (SIGNIN.domain,
 * Tier 1). Turning it on needs the Owner's own signed-in account to be on that domain; a refusal
 * is shown as an alert and nothing is saved.
 */
import { useId, useState } from "react";
import { FieldError } from "../ds/FieldError";

export interface SignInOutcome {
  ok: boolean;
  message: string;
}

export function SignInPanel({
  domain,
  onSet,
}: {
  domain: string | null;
  onSet: (domain: string | null) => Promise<SignInOutcome>;
}) {
  const [value, setValue] = useState(domain ?? "");
  const [on, setOn] = useState(domain !== null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputId = useId();
  const errorId = `${inputId}-error`;
  const shown = value.trim() || "your company domain";

  const toggle = async () => {
    setBusy(true);
    setError(null);
    setStatus("Saving…");
    const r = await onSet(on ? null : value);
    setBusy(false);
    if (r.ok) {
      setOn(!on);
      setStatus(r.message);
    } else {
      setStatus(null);
      setError(r.message);
    }
  };

  return (
    <section aria-labelledby="signin-domain-h" id="sign-in">
      <h2 id="signin-domain-h">Sign-in</h2>
      <div data-contract="SIGNIN.domain" className="stack">
        <label htmlFor={inputId}>Company domain</label>
        <input
          id={inputId}
          value={value}
          disabled={busy}
          placeholder="acme.com"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => setValue(e.target.value)}
        />
        <div className="action-row">
          <button type="button" role="switch" aria-checked={on} className="btn switch" disabled={busy} onClick={toggle}>
            <span className="switch-track" aria-hidden="true">
              <span className="switch-thumb" />
            </span>
            Only allow accounts from {shown}
          </button>
        </div>
        {error ? <FieldError fieldId={inputId} message={error} /> : null}
        <p className="wrap muted">
          Google confirms the company an account belongs to. Personal accounts and other companies can&rsquo;t sign in to
          this workspace. Your Google Workspace admin can also allow or block this app for everyone.
        </p>
        {status ? (
          <p role="status" className="wrap">
            {status}
          </p>
        ) : null}
      </div>
    </section>
  );
}
