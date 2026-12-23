"use client";

/**
 * Setup step 2 "Your company" (F-S1-04; contract rows SETUP.company.url, SETUP.company.text,
 * SETUP.company.confirm, SETUP.company.founder.remove). Paste a website and we read the whole site and
 * public pages about the company and its founders (D267), then draft what you sell, who buys it
 * and why, or write about 3 sentences instead; either path alone is enough. The founder then
 * checks the three answers and the offering kind and presses "Looks right".
 *
 * Every field is controlled (UI-17: a refused save never wipes an edit), carries the right
 * `autocomplete` token and its own `name` (UI-65), and is linked to its message (UI-78). The
 * container reads and saves only through the setup API (the shared action wrapper).
 */
import { useEffect, useRef, useState } from "react";
import type { AnswerField, CompanyResearch, ProfileFields, ResearchPageKind } from "@/lib/setup/profile";
import type { ResearchProgress } from "@/lib/setup/company-research";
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
  reading,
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
  /** Set while the site is being read. */
  reading?: ResearchProgress | null;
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
      <p className="wrap">
        Paste your website. We read the whole site, then your founders&rsquo; own sites, articles and interviews, and draft what you sell, who buys it and
        why. You check it next.
      </p>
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
      {reading ? (
        <p className="notice wrap" data-testid="reading-progress">
          {readingLine(reading)}
        </p>
      ) : (
        <p className="setup-hint">Takes about 2 minutes. Our estimate: $0.10 to $0.30 of your Claude credit. LinkedIn is never read.</p>
      )}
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

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function readingLine(p: ResearchProgress): string {
  const found = p.founders.length ? ` Founders found: ${p.founders.join(", ")}.` : "";
  return `Reading… ${count(p.pagesRead, "page")} so far.${found} Keep this page open.`;
}

const PAGE_GROUPS: ReadonlyArray<[ResearchPageKind, string]> = [
  ["own_site", "Your website"],
  ["founder_site", "Founders' own sites"],
  ["interview", "Interviews"],
  ["article", "Articles and other pages"],
];

/** What setup found: the founders, and every page with its link, so the founder can check it. */
export function CompanyFindings({ research, onRemoveFounder }: { research: CompanyResearch; onRemoveFounder: (name: string) => void }) {
  const { founders, pages } = research;
  return (
    <>
      <h3>Founders</h3>
      {founders.length === 0 ? (
        <p className="setup-hint">We didn&rsquo;t find any founders by name on the pages we read.</p>
      ) : (
        <ul className="setup-found">
          {founders.map((f) => (
            <li key={f.name}>
              <div className="wrap">
                <strong>{f.name}</strong>, {f.role}
                {f.background.length ? <p className="setup-hint">{f.background.join(". ")}</p> : null}
              </div>
              <Button contract="SETUP.company.founder.remove" ariaLabel={`Remove ${f.name}`} onClick={() => onRemoveFounder(f.name)}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <details className="setup-pages">
        <summary>What we read: {count(pages.filter((p) => p.read).length, "page")}</summary>
        {PAGE_GROUPS.map(([kind, label]) => {
          const group = pages.filter((p) => p.kind === kind);
          if (group.length === 0) return null;
          return (
            <div key={kind}>
              <h4>{label}</h4>
              <ul>
                {group.map((p) => (
                  <li key={p.url} className="wrap">
                    <a href={p.url} target="_blank" rel="noopener noreferrer">
                      {p.title}
                    </a>
                    {p.read ? null : " (found, not read)"}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </details>
    </>
  );
}

export function CompanyConfirm({
  fields,
  errors,
  fromUrl,
  research,
  onRemoveFounder,
  busy,
  onChange,
  onConfirm,
}: {
  fields: ProfileFields;
  errors: Partial<Record<AnswerField, string>>;
  fromUrl: boolean;
  research?: CompanyResearch | null;
  onRemoveFounder?: (name: string) => void;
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
        {!fromUrl
          ? "Check this and change anything that's off."
          : research && !research.siteRead
            ? "We couldn't open your website, so we drafted this from other public pages about your company. Check it closely."
            : "We drafted this from your website and public pages about your company. Change anything that's off."}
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
      {research && onRemoveFounder ? <CompanyFindings research={research} onRemoveFounder={onRemoveFounder} /> : null}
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
  const [research, setResearch] = useState<CompanyResearch | null>(saved?.research ?? null);
  const [removed, setRemoved] = useState<string[]>([]);
  const [reading, setReading] = useState<ResearchProgress | null>(null);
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
    setResearch(r.profile.research ?? null);
    setRemoved([]);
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
      setReading({ pagesRead: 0, founders: [] });
      const r = await api.readSite(url, base.current, setReading).finally(() => setReading(null));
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
      const r = await api.confirm(fields, base.current, removed);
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
    const shown = research ? { ...research, founders: research.founders.filter((f) => !removed.includes(f.name)) } : null;
    const onRemoveFounder = (name: string) => {
      setRemoved((r) => [...r, name]);
      announce(`${name} removed.`);
      // The pressed button is gone, so focus moves to the step's heading.
      focusOn("step-company-h");
    };
    return (
      <CompanyConfirm
        fields={fields}
        errors={errors}
        fromUrl={fromUrl}
        research={shown}
        onRemoveFounder={onRemoveFounder}
        busy={busy}
        onChange={setFields}
        onConfirm={onConfirm}
      />
    );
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
      reading={reading}
      onUrlChange={setUrl}
      onTextChange={setText}
      onReadSite={onReadSite}
      onToggleText={() => setMode((m) => (m === "text" ? "url" : "text"))}
      onContinueText={onContinueText}
      onConnectClaude={onConnectClaude}
    />
  );
}
