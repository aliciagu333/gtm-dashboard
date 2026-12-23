"use client";

/**
 * Setup step "Connect Claude" (D264; contract row KEY.save): the guide, one field, one button. A
 * working key moves on by itself. A problem stays here, next to the field, with the pasted key
 * still in it. The key never leaves this browser except to Anthropic.
 */
import { useRef, useState } from "react";
import type { ConnectKeyResult } from "@/lib/ai/connect-key";
import { Button } from "../ds/Button";
import { ClaudeGuide } from "../ds/ClaudeGuide";
import { FieldError } from "../ds/FieldError";

const FIELD = "setup-claude-key";

export function ClaudeStep({
  masked,
  onConnect,
  onSkip,
  onDone,
  announce,
}: {
  masked: string | null;
  onConnect: (raw: string) => Promise<ConnectKeyResult>;
  onSkip: () => void;
  onDone: () => void;
  announce: (m: string) => void;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(masked !== null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const submit = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    announce("Testing your key…");
    try {
      const r = await onConnect(value);
      if (r.saved) setSaved(true);
      if (r.code === "ok") {
        announce("Claude is connected.");
        onDone();
        return;
      }
      announce("");
      setError(r.message);
      document.getElementById(FIELD)?.focus();
    } catch {
      announce("");
      setError("Something went wrong while saving. Try again.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <section className="setup-step" aria-labelledby="step-claude-h" aria-busy={busy || undefined}>
      <h2 id="step-claude-h" tabIndex={-1}>
        Connect Claude
      </h2>
      <p className="wrap">Claude does the research and writes the drafts, on your own account. This takes about 3 minutes.</p>
      {masked ? <p className="notice wrap">{`Claude is already connected with ${masked}. Paste a new key only to replace it.`}</p> : null}
      <ClaudeGuide />
      <div className="setup-field">
        <label htmlFor={FIELD}>Paste your key</label>
        <input
          id={FIELD}
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="sk-ant-…"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${FIELD}-error ${FIELD}-hint` : `${FIELD}-hint`}
        />
        <p id={`${FIELD}-hint`} className="setup-hint">
          It stays in this browser and goes only to Anthropic. It is never in a backup.
        </p>
        {error ? <FieldError fieldId={FIELD} message={error} /> : null}
      </div>
      <div className="action-row">
        <Button contract="KEY.save" primary onClick={() => void submit()}>
          Save and test
        </Button>
        <Button contract="SETUP.claude.skip" onClick={saved ? onDone : onSkip}>
          {saved ? "Continue" : "Skip for now"}
        </Button>
      </div>
    </section>
  );
}
