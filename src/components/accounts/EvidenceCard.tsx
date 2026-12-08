"use client";

/**
 * One evidence card (F-S2-06, CARD.source, CARD.wrong): the claim, the verified quote, the
 * source link with its age, and the founder's "Wrong" flag with Undo. Claims and quotes are
 * scraped or model-written text: they render as plain text with any markup removed (SEC-10),
 * and a source link is shown only for an https URL (opened in a new tab, noopener).
 */
import { PlainText } from "@/lib/ui/plain-text";
import { Button } from "../ds/Button";

export interface EvidenceCardData {
  cardId: string;
  claim: string;
  quote: string;
  url: string;
  publishedAt: string | null;
  ageLabel: string;
  stale: boolean;
  sourceGone: boolean;
  wrong: boolean;
  disconfirming: boolean;
}

/** Text of untrusted input with anything tag-like removed, so no markup survives even as text. */
export function displayText(raw: string): string {
  return raw.replace(/<[^>]*>?/g, " ").replace(/\s+/g, " ").trim();
}

/** The URL if it is https, else null (SEC-10: no javascript:, data: or http: links). */
export function safeHttpsUrl(raw: string): string | null {
  const s = raw.trim();
  if (!/^https:\/\//i.test(s)) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "source";
  }
}

export function EvidenceCard({
  card,
  onWrong,
  onUndo,
  busy,
}: {
  card: EvidenceCardData;
  onWrong?: (cardId: string) => void;
  onUndo?: (cardId: string) => void;
  busy?: boolean;
}) {
  const href = card.sourceGone ? null : safeHttpsUrl(card.url);
  const greyed = card.stale || card.wrong;
  return (
    <article id={`card-${card.cardId}`} className={greyed ? "card evidence-card muted" : "card evidence-card"} data-card-id={card.cardId}>
      <p className="wrap">
        <strong>
          <PlainText>{displayText(card.claim)}</PlainText>
        </strong>
      </p>
      <p className="wrap">
        &ldquo;<PlainText>{displayText(card.quote)}</PlainText>&rdquo;
      </p>
      <p className="wrap muted">
        {card.sourceGone ? (
          <span>Source no longer available</span>
        ) : href ? (
          <a href={href} target="_blank" rel="noopener noreferrer" data-contract="CARD.source">
            Source: {hostOf(href)}
          </a>
        ) : (
          <span>Source link not shown</span>
        )}
        {" · "}
        <span>{card.ageLabel}</span>
      </p>
      {card.disconfirming ? <p className="chip">Argues against</p> : null}
      {card.stale ? <p className="wrap muted">Out of date. Not used in new drafts.</p> : null}
      {card.wrong ? (
        <p className="wrap" role="status">
          You marked this wrong. It isn&apos;t used in drafts.{" "}
          {onUndo ? (
            <Button contract="CARD.wrong" onClick={() => onUndo(card.cardId)} disabled={busy}>
              Undo
            </Button>
          ) : null}
        </p>
      ) : onWrong ? (
        <Button contract="CARD.wrong" onClick={() => onWrong(card.cardId)} disabled={busy} ariaLabel="Mark this fact as wrong">
          Wrong
        </Button>
      ) : null}
    </article>
  );
}
