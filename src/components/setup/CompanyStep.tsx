"use client";

/**
 * Setup step 2 "Your company" (F-S1-04; contract rows SETUP.company.url, SETUP.company.text,
 * SETUP.company.confirm). Paste a website and the setup profiler drafts what you sell, who buys
 * it and why, or write about 3 sentences instead; either path alone is enough. The founder then
 * checks the three answers and the offering kind and presses "Looks right".
 *
 * Every field is controlled (UI-17: a refused save never wipes an edit), carries the right
 * `autocomplete` token and its own `name` (UI-65), and is linked to its message (UI-78). The
 * container reads and saves only through the setup API (the shared action wrapper).
 */
import { useEffect, useRef, useState } from "react";
import type { AnswerField, ProfileFields } from "@/lib/setup/profile";
import type { SetupApi, SetupResult, SetupState } from "@/lib/app/setup-types";
import { Button } from "../ds/Button";
import { FieldError } from "../ds/FieldError";

const URL_ID = "company-website";
const TEXT_ID = "company-description";
const FIELD_IDS: Record<AnswerField, string> = { product: "profile-product", customer: "profile-customer", value: "profile-value" };
const LABELS: Record<AnswerField, string> = { product: "What you sell", customer: "Who buys it", value: "Why they buy it" };

const describedBy = (...ids: Array<string | null | false | undefined>) => ids.filter(Boolean).join(" ") || undefined;

export function CompanyEntry({
  mode,
  url,
  text,
  urlError,
  textError,
  message,
  busy,
  onUrlChange,
  onTextChange,
  onReadSite,
  onToggleText,
  onContinueText,
  onConnectClaude,
}: {
  mode: "url" | "text";
  url: string;
  text: string;
  urlError: string | null;
  textError: string | null;
  message: string | null;
  busy: boolean;
  onUrlChange: (v: string) => void;
  onTextChange: (v: string) => void;
  onReadSite: () => void;
  onToggleText: () => void;
  onContinueText: () => void;
  /** Set while Claude isn't connected: reading a website needs it (D264). */
  onConnectClaude?: () => void;
}) {
  const open = mode === "text";
  return (
    <section className="setup-step" aria-labelledby="step-company-h" aria-busy={busy || undefined}>
      <h2 id="step-company-h" tabIndex={-1}>
        Your company
      </h2>
      <p className="wrap">Paste your website and we&rsquo;ll draft what you sell, who buys it and why. You check it next.</p>
      {onConnectClaude ? (
        <div className="action-row">
          <p className="notice wrap">Reading your website needs Claude.</p>
          <Button contract="SETUP.claude.open" onClick={onConnectClaude}>
            Connect Claude
          </Button>
        </div>
      ) : null}
      <div className="setup-field">
        <label htmlFor={URL_ID}>Your website</label>
        <input
          id={URL_ID}
          name="company-website"
          type="url"
          inputMode="url"
          autoComplete="url"
          spellCheck={false}
          value={url}
          onChange={(e) => onUrlChange(e.target.value)}
          aria-invalid={urlError ? true : undefined}
          aria-describedby={describedBy(urlError && `${URL_ID}-error`)}
        />
        {urlError ? <FieldError fieldId={URL_ID} message={urlError} /> : null}
      </div>
      <div className="action-row">
        <Button contract="SETUP.company.url" primary={!open} onClick={onReadSite}>
          Read my site
        </Button>
      </div>
      {message ? <p className="notice wrap">{message}</p> : null}
      <button
        type="button"
        className="btn setup-text-toggle"
        data-contract="SETUP.company.text"
        aria-expanded={open}
        aria-controls="company-text-panel"
        onClick={onToggleText}
      >
        Write it instead
      </button>
      <div id="company-text-panel" className="setup-step" hidden={!open}>
        {open ? (
          <>
            <div className="setup-field">
              <label htmlFor={TEXT_ID}>What you sell, in about 3 sentences</label>
              <p id={`${TEXT_ID}-hint`} className="setup-hint">
                Say what it is, who buys it and why they buy it.
              </p>
              <textarea
                id={TEXT_ID}
                name="company-description"
                autoComplete="off"
                rows={4}
                maxLength={1500}
                value={text}
                onChange={(e) => onTextChange(e.target.value)}
                aria-invalid={textError ? true : undefined}
                aria-describedby={describedBy(`${TEXT_ID}-hint`, textError && `${TEXT_ID}-error`)}
              />
              {textError ? <FieldError fieldId={TEXT_ID} message={textError} /> : null}
            </div>
            <div className="action-row">
              <Button contract="SETUP.company.text" primary onClick={onContinueText}>
                Continue
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}

export function CompanyConfirm({
  fields,
  errors,
  fromUrl,
  busy,
  onChange,
  onConfirm,
}: {
  fields: ProfileFields;
  errors: Partial<Record<AnswerField, string>>;
  fromUrl: boolean;
  busy: boolean;
  onChange: (f: ProfileFields) => void;
  onConfirm: () => void;
}) {
  return (
    <section className="setup-step" aria-labelledby="step-company-h" aria-busy={busy || undefined}>
      <h2 id="step-company-h" tabIndex={-1}>
        Your company
      </h2>
      <p className="wrap">
        {fromUrl ? "We drafted this from your website. Change anything that's off." : "Check this and change anything that's off."}
      </p>
      {(["product", "customer", "value"] as const).map((k) => {
        const id = FIELD_IDS[k];
        return (
          <div key={k} className="setup-field">
            <label htmlFor={id}>{LABELS[k]}</label>
            <input
              id={id}
              name={id}
              type="text"
              value={fields[k]}
              autoComplete="off"
              maxLength={500}
              onChange={(e) => onChange({ ...fields, [k]: e.target.value })}
              aria-invalid={errors[k] ? true : undefined}
              aria-describedby={describedBy(errors[k] && `${id}-error`)}
            />
            {errors[k] ? <FieldError fieldId={id} message={errors[k] as string} /> : null}
          </div>
        );
      })}
      <fieldset className="setup-choices">
        <legend>Do you sell a product or a service?</legend>
        {(
          [
            ["product", "A product"],
            ["services", "A service"],
          ] as const
        ).map(([v, label]) => (
          <div key={v} className="setup-choice">
            <input
              type="radio"
              id={`profile-offering-${v}`}
              name="profile-offering"
              value={v}
              checked={fields.offering_kind === v}
              onChange={() => onChange({ ...fields, offering_kind: v })}
            />
            <label htmlFor={`profile-offering-${v}`}>{label}</label>
          </div>
        ))}
      </fieldset>
      <div className="action-row">
        <Button contract="SETUP.company.confirm" primary onClick={onConfirm}>
          Looks right
        </Button>
      </div>
    </section>
  );
}

const EMPTY: ProfileFields = { product: "", customer: "", value: "", offering_kind: "product" };

const fieldsOf = (r: SetupResult): ProfileFields | null =>
  r.ok && r.profile
    ? { product: r.profile.product, customer: r.profile.customer, value: r.profile.value, offering_kind: r.profile.offering_kind }
    : null;

/** Step 2's container: entry (website or text) until a draft exists, then the confirm screen. */
export function CompanyStep({
  api,
  state,
  onDone,
  announce,
  onConnectClaude,
}: {
  api: SetupApi;
  state: SetupState;
  onDone: () => void;
  announce: (m: string) => void;
  onConnectClaude?: () => void;
}) {
  const saved = state.profile;
  const [screen, setScreen] = useState<"entry" | "confirm">(saved ? "confirm" : "entry");
  const [mode, setMode] = useState<"url" | "text">("url");
  const [url, setUrl] = useState(saved?.source?.kind === "url" ? saved.source.url : "");
  const [text, setText] = useState(saved?.source?.kind === "text" ? saved.source.text : "");
  const [urlError, setUrlError] = useState<string | null>(null);
  const [textError, setTextError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [fields, setFields] = useState<ProfileFields>(saved ? fieldsOf({ ok: true, applied: false, profile: saved })! : EMPTY);
  const [fromUrl, setFromUrl] = useState(saved?.source?.kind === "url");
  const [errors, setErrors] = useState<Partial<Record<AnswerField, string>>>({});
  const [busy, setBusy] = useState(false);
  const base = useRef(state.version);
  const inFlight = useRef(false);
  // Focus moves to the field that needs the founder next (UI-78), after the screen re-renders.
  const [focusReq, setFocusReq] = useState<{ id: string; n: number } | null>(null);
  const focusOn = (id: string) => setFocusReq((f) => ({ id, n: (f?.n ?? 0) + 1 }));
  useEffect(() => {
    if (focusReq) document.getElementById(focusReq.id)?.focus();
  }, [focusReq]);

  const run = async (fn: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const toConfirm = (r: SetupResult, viaUrl: boolean) => {
    const f = fieldsOf(r);
    if (!f || !r.ok || !r.profile) return;
    base.current = `r${r.profile.rev}`;
    setFields(f);
    setErrors({});
    setFromUrl(viaUrl);
    setScreen("confirm");
    focusOn(FIELD_IDS.product);
  };

  const onReadSite = () =>
    run(async () => {
      setUrlError(null);
      setMessage(null);
      announce("Reading your site…");
      const r = await api.readSite(url, base.current);
      if (r.ok) {
        announce("Draft ready. Check it below.");
        toConfirm(r, true);
        return;
      }
      if (r.field === "url" && !r.textPath) {
        setUrlError(r.message);
        announce("Check the website address.");
        focusOn(URL_ID);
        return;
      }
      setMessage(r.message);
      announce(r.textPath ? "Your site wasn't read. You can write about your company instead." : "Not read.");
      if (r.textPath) {
        setMode("text");
        focusOn(TEXT_ID);
      }
    });

  const onContinueText = () =>
    run(async () => {
      setTextError(null);
      const r = await api.saveText(text, base.current);
      if (r.ok) {
        announce("Draft ready. Check it below.");
        toConfirm(r, false);
        return;
      }
      if (r.field === "text") {
        setTextError(r.message);
        focusOn(TEXT_ID);
        return;
      }
      setMessage(r.message);
    });

  const onConfirm = () =>
    run(async () => {
      const r = await api.confirm(fields, base.current);
      if (r.ok) {
        setErrors({});
        announce("Saved.");
        onDone();
        return;
      }
      if (r.errors) {
        setErrors(r.errors);
        const first = (["product", "customer", "value"] as const).find((k) => r.errors?.[k]);
        if (first) focusOn(FIELD_IDS[first]);
        return;
      }
      announce(r.message);
    });

  if (screen === "confirm") {
    return <CompanyConfirm fields={fields} errors={errors} fromUrl={fromUrl} busy={busy} onChange={setFields} onConfirm={onConfirm} />;
  }
  return (
    <CompanyEntry
      mode={mode}
      url={url}
      text={text}
      urlError={urlError}
      textError={textError}
      message={message}
      busy={busy}
      onUrlChange={setUrl}
      onTextChange={setText}
      onReadSite={onReadSite}
      onToggleText={() => setMode((m) => (m === "text" ? "url" : "text"))}
      onContinueText={onContinueText}
      onConnectClaude={onConnectClaude}
    />
  );
}
