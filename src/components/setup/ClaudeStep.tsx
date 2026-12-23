"use client";

/**
 * Setup step "Connect Claude" (D264, D267; contract rows KEY.paste and KEY.save): two links and
 * one "Paste key" button that takes the copied key and tests it. Pasting into the field tests it
 * too. A working key moves on by itself. A problem stays here, next to the field, with the key
 * still in it. The key never leaves this browser except to Anthropic.
 */
import { useEffect, useRef, useState } from "react";
import type { ConnectKeyResult } from "@/lib/ai/connect-key";
import { isAnthropicKeyShape } from "@/lib/ai/keystore";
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

  // A test that ends after the founder has skipped or gone back must not move them again.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      if (inFlight.current) announce("");
    };
  }, [announce]);

  const problem = (message: string) => {
    announce("");
    setError(message);
    document.getElementById(FIELD)?.focus();
  };

  const submit = async (raw: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    announce("Testing your key…");
    try {
      const r = await onConnect(raw);
      if (!here.current) return;
      if (r.saved) setSaved(true);
      if (r.code === "ok") {
        announce("Claude is connected.");
        onDone();
      } else {
        problem(r.message);
      }
    } catch {
      if (here.current) problem("Something went wrong while saving. Try again.");
    } finally {
      inFlight.current = false;
      if (here.current) setBusy(false);
    }
  };

  const pasteKey = async () => {
    if (inFlight.current) return;
    let text: string;
    try {
      text = (await navigator.clipboard.readText()).trim();
    } catch {
      // The browser said no, or has no clipboard access: pasting into the field works everywhere.
      if (here.current) problem("Your browser didn't share the copied key. Paste it here instead.");
      return;
    }
    if (!here.current) return;
    // Anything else on the clipboard is private: it is dropped, never shown or sent.
    if (!isAnthropicKeyShape(text)) return problem("That isn't a key. Copy the key first, then press Paste key.");
    setValue(text);
    await submit(text);
  };

  return (
    <section className="setup-step" aria-labelledby="step-claude-h" aria-busy={busy || undefined}>
      <h2 id="step-claude-h" tabIndex={-1}>
        Connect Claude
      </h2>
      <p className="wrap">Claude does the research and writes the drafts, on your own account.</p>
      {masked ? <p className="notice wrap">{`Claude is already connected with ${masked}. Paste a new key only to replace it.`}</p> : null}
      <ClaudeGuide
        paste={
          <Button contract="KEY.paste" primary onClick={() => void pasteKey()}>
            Paste key
          </Button>
        }
      />
      <div className="setup-field">
        <label htmlFor={FIELD}>Or paste your key here</label>
        <input
          id={FIELD}
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="sk-ant-…"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onPaste={(e) => {
            const text = e.clipboardData.getData("text").trim();
            if (!isAnthropicKeyShape(text) || inFlight.current) return;
            e.preventDefault();
            setValue(text);
            void submit(text);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${FIELD}-error ${FIELD}-hint` : `${FIELD}-hint`}
        />
        <p id={`${FIELD}-hint`} className="setup-hint">
          It stays in this browser and goes only to Anthropic. It is never in a backup.
        </p>
        {error ? <FieldError fieldId={FIELD} message={error} /> : null}
      </div>
      <div className="action-row">
        <Button contract="KEY.save" onClick={() => void submit(value)}>
          Save and test
        </Button>
        <Button contract="SETUP.claude.skip" onClick={saved ? onDone : onSkip}>
          {saved ? "Continue" : "Skip for now"}
        </Button>
      </div>
    </section>
  );
}
