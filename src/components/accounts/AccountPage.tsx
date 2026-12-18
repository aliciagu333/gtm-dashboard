"use client";

/**
 * The account page (F-S2-04, SCREENS_SPEC §4): fit as "Meets N of 10", the header lines (Why now,
 * Why them, Best person) each linking to its card, the hypothesis rows, the evidence cards, the
 * people with "Where this came from", and "All 10 criteria". Every scraped or model-written
 * string renders as plain text (SEC-10); names arrive cleaned and isolated (UI-62, UI-93).
 */
import { initialsOf } from "@/lib/queue/brief";
import { useState } from "react";
import type { AccountPageView, HeaderLine } from "@/lib/accounts/page";
import type { PersonLineage } from "@/lib/accounts/lineage";
import { PlainText } from "@/lib/ui/plain-text";
import { Button } from "../ds/Button";
import { EvidenceCard, displayText, safeHttpsUrl } from "./EvidenceCard";

/** In-page link to an evidence card's anchor (the card renders id="card-<id>"). */
const cardAnchor = (id: string): string => `${"#"}card-${id}`;

const STATE_WORDS = { met: "Met", not_met: "Not met", unknown: "Unknown" } as const;

/** people.email_status in words (F-S2-09). */
export const EMAIL_WORDS: Record<string, string> = {
  valid: "Verified",
  founder_confirmed: "Confirmed by you",
  invalid: "Not a working address",
  unverified: "Not verified yet",
};

/** PERSON.region.set choices; "unknown" stays unknown and is asked at send time. */
const REGION_CHOICES = [
  { value: "unknown", label: "Not set" },
  { value: "us", label: "US" },
  { value: "uk", label: "UK" },
  { value: "eu", label: "EU" },
  { value: "ca", label: "Canada" },
  { value: "other", label: "Other" },
] as const;

function Line({ label, line }: { label: string; line: HeaderLine }) {
  return (
    <li className="wrap">
      {line.cardId ? (
        <a href={cardAnchor(line.cardId)} data-contract="ACCT.header.link">
          <strong>{label}: </strong>
          <PlainText>{displayText(line.text ?? "")}</PlainText>
        </a>
      ) : (
        <>
          <strong>{label}: </strong>
          <span className="muted">{line.gap}</span>
        </>
      )}
    </li>
  );
}

export interface AccountPageHandlers {
  onWrong?: (cardId: string) => void;
  onUndo?: (cardId: string) => void;
  /** Loads "Where this came from" for one person. */
  onLineage?: (personId: string) => Promise<PersonLineage>;
  /** PERSON.email.verify "Verify again". */
  onVerify?: (personId: string) => void;
  /** PERSON.email.confirm "I confirm this address". */
  onConfirm?: (personId: string) => void;
  /** PERSON.region.set. */
  onRegion?: (personId: string, region: string) => void;
  /** PERSON.find_more "Find another contact". */
  onFindMore?: () => void;
}

export function AccountPage({ view, handlers = {}, busy, status }: { view: AccountPageView; handlers?: AccountPageHandlers; busy?: boolean; status?: string | null }) {
  const [showCriteria, setShowCriteria] = useState(false);
  const [lineage, setLineage] = useState<Record<string, PersonLineage | undefined>>({});

  const toggleLineage = async (personId: string) => {
    if (lineage[personId]) {
      setLineage((l) => ({ ...l, [personId]: undefined }));
      return;
    }
    if (!handlers.onLineage) return;
    const l = await handlers.onLineage(personId);
    setLineage((x) => ({ ...x, [personId]: l }));
  };

  return (
    <section aria-labelledby="account-title" className="acct-page">
      <div className="acct-page-head">
        <span className="logo logo-lg" aria-hidden="true">
          {initialsOf(view.company)}
        </span>
        <div className="acct-page-title">
          <h1 id="account-title" className="wrap">
            <PlainText>{view.company}</PlainText>
          </h1>
          <p className="muted wrap">
            {view.domain} · {view.fit} · Evidence: <span>{view.strength.word}</span>
          </p>
        </div>
      </div>
      <p className="muted wrap">{view.strength.todo}</p>
      {view.flags.parked ? (
        <p className="notice wrap" role="status">
          This web address looks parked or for sale, so we stopped researching it.
        </p>
      ) : null}
      {view.flags.redirectedTo ? (
        <p className="notice wrap" role="status">
          This web address now goes to {view.flags.redirectedTo}. We paused research until you confirm it&apos;s the same company.
        </p>
      ) : null}
      {status ? (
        <p className="notice wrap" role="status">
          {status}
        </p>
      ) : null}

      <div className="deck-decision acct-decision">
        <p className="eyebrow deck-decision-eyebrow">
          <span aria-hidden="true">→</span> Decision
        </p>
        {view.headline ? (
          <p className="deck-decision-headline wrap">
            <PlainText>{displayText(view.headline)}</PlainText>
          </p>
        ) : null}
        <ul className="head-lines">
          <Line label="Why now" line={view.headers.whyNow} />
          <Line label="Why them" line={view.headers.whyThem} />
          <Line label="Best person" line={view.headers.bestPerson} />
        </ul>
      </div>

      <h2>Why we think they need you</h2>
      {view.hypothesis ? (
        <p className="wrap">
          <PlainText>{displayText(view.hypothesis)}</PlainText>
        </p>
      ) : null}
      <dl className="why-dl">
        {view.rows.map((r) => (
          <div key={r.label}>
            <dt>
              <strong>{r.label}</strong>
            </dt>
            <dd className={r.gap ? "muted wrap" : "wrap"}>
              <PlainText>{displayText(r.text)}</PlainText>
              {r.cardIds.map((id) => (
                <span key={id}>
                  {" "}
                  <a href={cardAnchor(id)} data-contract="ACCT.header.link">
                    See source
                  </a>
                </span>
              ))}
            </dd>
          </div>
        ))}
      </dl>

      <h2>People</h2>
      {view.people.length === 0 ? <p className="muted">We couldn&apos;t confirm who to contact yet.</p> : null}
      {view.people.map((p) => {
        const l = lineage[p.personId];
        const headId = `person-${p.personId}`;
        const regionId = `region-${p.personId}`;
        return (
          <section key={p.personId} aria-labelledby={headId} className="card person-card">
            <h3 id={headId} className="wrap">
              <PlainText>{p.line}</PlainText>
            </h3>
            {p.title ? (
              <p className="muted wrap">
                <PlainText>{p.title}</PlainText>
              </p>
            ) : null}
            {p.roleReason ? (
              <p className="muted wrap">
                <PlainText>{displayText(p.roleReason)}</PlainText>
              </p>
            ) : null}
            <p className="wrap">
              Email: <span>{EMAIL_WORDS[p.emailStatus] ?? p.emailStatus}</span>
            </p>
            {handlers.onVerify ? (
              <Button contract="PERSON.email.verify" onClick={() => handlers.onVerify?.(p.personId)} disabled={busy}>
                Verify again
              </Button>
            ) : null}{" "}
            {handlers.onConfirm && p.emailStatus === "unverified" ? (
              <Button contract="PERSON.email.confirm" onClick={() => handlers.onConfirm?.(p.personId)} disabled={busy}>
                I confirm this address
              </Button>
            ) : null}
            {handlers.onRegion ? (
              <p className="wrap">
                <label htmlFor={regionId}>Region</label>{" "}
                <select
                  id={regionId}
                  data-contract="PERSON.region.set"
                  value={p.region ?? "unknown"}
                  disabled={busy}
                  onChange={(e) => handlers.onRegion?.(p.personId, e.target.value)}
                >
                  {REGION_CHOICES.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </p>
            ) : null}
            {handlers.onLineage ? (
              <Button contract="ACCT.lineage" onClick={() => void toggleLineage(p.personId)} ariaExpanded={!!l} ariaControls={`lineage-${p.personId}`}>
                Where this came from
              </Button>
            ) : null}
            {l ? (
              <div id={`lineage-${p.personId}`} role="region" aria-label="Where this came from">
                <ul className="plain-list">
                  {l.sources.map((s) => {
                    const href = s.sourceGone ? null : safeHttpsUrl(s.url);
                    return (
                      <li key={s.cardId} className="wrap">
                        {href ? (
                          <a href={href} target="_blank" rel="noopener noreferrer" data-contract="CARD.source">
                            {new URL(href).hostname}
                          </a>
                        ) : (
                          <span>Source no longer available</span>
                        )}
                        {s.date ? <span className="muted"> · {s.date.slice(0, 10)}</span> : null}
                      </li>
                    );
                  })}
                </ul>
                {l.messages.length === 0 ? <p className="muted">{l.emptyMessages}</p> : null}
              </div>
            ) : null}
          </section>
        );
      })}
      {handlers.onFindMore ? (
        <p>
          <Button contract="PERSON.find_more" onClick={() => handlers.onFindMore?.()} disabled={busy}>
            Find another contact
          </Button>
        </p>
      ) : null}

      <h2>Evidence</h2>
      {view.cards.length === 0 ? <p className="muted">No evidence yet. Research this account to find some.</p> : null}
      {view.cards.map((c) => (
        <EvidenceCard key={c.cardId} card={c} onWrong={handlers.onWrong} onUndo={handlers.onUndo} busy={busy} />
      ))}

      <h2>
        <Button contract="ACCT.criteria" onClick={() => setShowCriteria((v) => !v)} ariaExpanded={showCriteria} ariaControls="all-criteria">
          All 10 criteria
        </Button>
      </h2>
      {showCriteria ? (
        <ol id="all-criteria" className="crit-list">
          {view.criteria.map((c) => (
            <li key={c.position} className={`wrap crit-${c.state.replace("_", "-")}`}>
              <strong>
                <PlainText>{c.label}</PlainText>
              </strong>
              {c.required ? <span className="muted"> (required)</span> : null}: {STATE_WORDS[c.state]}
              {c.state === "unknown" ? (
                <span className="muted"> · {c.gap}</span>
              ) : c.cardId ? (
                <>
                  {" · "}
                  <a href={cardAnchor(c.cardId)}>See source</a>
                  <span className="muted"> · {c.strength}</span>
                </>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
