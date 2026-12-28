"use client";

/**
 * One card of the review deck (F-S3-06). Every shortcut has a visible button doing the same
 * action; buttons render disabled until the app has hydrated (UI-35). Approve (BP-09) is enabled
 * only when the shared policy allows it (UI-49): an unusual item waits until its evidence is opened.
 */
import type { ReactNode } from "react";
import { Button } from "@/components/ds/Button";
import { DECK_SKIP_REASONS as SKIP_REASONS, SKIP_REASON_LABELS, type SkipReason } from "@/lib/queue/deck";
import { ALREADY_REVIEWED } from "@/lib/queue/copy";
import type { DeckBrief } from "@/lib/queue/brief";
import { initialsOf } from "@/lib/queue/brief";

export interface DeckCardData {
  id: string;
  version: number;
  kind: string;
  title: string;
  statusWords: string;
  domain?: string;
  tier?: string | null;
  /** BP-28: the config version the drafts were written under (data-config-version). */
  configVersion?: number | null;
}

export interface DeckApproval {
  enabled: boolean;
  reason: string | null;
  unusual: string[];
  evidenceOpened: boolean;
  approving: boolean;
  message: string | null;
}

export function DeckCard({
  card,
  focused = false,
  reviewed = false,
  askingReason = false,
  busy = false,
  onSkip,
  onLater,
  onEdit,
  onReason,
  onCancelReason,
  approval: approvalRead,
  onApprove,
  onOpenEvidence,
  onSequence,
  keyHints,
  brief,
  settling = false,
  onNear,
  children,
}: {
  card: DeckCardData;
  /** D244: the account brief (fit, decision, person, reasons); undefined while it loads. */
  brief?: DeckBrief | null;
  /** D278: its details are still arriving. Every button waits, so none moves under a click. */
  settling?: boolean;
  /** The pointer came over the card. */
  onNear?: () => void;
  /** Current shortcut per action; omitted or null when shortcuts are off (WCAG 2.1.4). */
  keyHints?: { edit: string; skip: string; later: string } | null;
  focused?: boolean;
  reviewed?: boolean;
  askingReason?: boolean;
  busy?: boolean;
  onSkip?: () => void;
  onLater?: () => void;
  onEdit?: () => void;
  onReason?: (r: SkipReason) => void;
  onCancelReason?: () => void;
  approval?: DeckApproval;
  onApprove?: () => void;
  onOpenEvidence?: () => void;
  onSequence?: () => void;
  children?: ReactNode;
}) {
  const off = busy || reviewed;
  const approval = settling ? undefined : approvalRead;
  const reasonId = `approve-why-${card.id}`;
  return (
    <article className={focused ? "deck-card deck-card-focused" : "deck-card"} data-item-id={card.id} data-version={card.version}
      data-config-version={card.configVersion ?? undefined}
      aria-current={focused ? "true" : undefined}
      aria-busy={settling || undefined}
      onPointerEnter={settling ? onNear : undefined}>
      <div className="acct-top">
        <div className="co">
          <span className="logo" aria-hidden="true">
            {brief?.initials ?? initialsOf(card.title)}
          </span>
          <div className="co-text">
            <h3 className="deck-card-title">{card.title}</h3>
            <p className="deck-card-meta eyebrow">
              {card.domain ? <span>{card.domain}</span> : null}
              {card.tier ? <span> · Tier {card.tier}</span> : null}
            </p>
          </div>
        </div>
        <p className="fit">{brief?.fit ?? ""}</p>
      </div>
      <p className="status-word">{reviewed ? ALREADY_REVIEWED : card.statusWords}</p>
      <div className="deck-decision">
        <p className="eyebrow deck-decision-eyebrow">
          <span aria-hidden="true">→</span> Decision
        </p>
        <p className="deck-decision-headline">{brief?.headline ?? "Review this account"}</p>
        <div className="plan">
          <div className="who">
            {brief?.person ? (
              <>
                <span className="av" aria-hidden="true">
                  {brief.person.initials}
                </span>
                <div>
                  <span className="pname">{brief.person.name}</span>
                  {brief.person.title ? <span className="prole">{brief.person.title}</span> : null}
                </div>
              </>
            ) : null}
          </div>
          {brief ? (
            <dl className="stats">
              <div>
                <dt>Emails</dt>
                <dd>{brief.emails}</dd>
              </div>
              <div>
                <dt>LinkedIn</dt>
                <dd>{brief.linkedin}</dd>
                <span className="stat-note">you send</span>
              </div>
              <div>
                <dt>Over</dt>
                <dd>{brief.days === 1 ? "1 day" : `${brief.days} days`}</dd>
              </div>
            </dl>
          ) : null}
        </div>
      {approval && approval.unusual.length > 0 ? (
        <div className="stack" role="group" aria-label="Check this one">
          <p className="wrap">
            <strong>Check this one</strong>: {approval.unusual.join("; ")}.
          </p>
          {!approval.evidenceOpened ? (
            <Button contract="DECK.evidence.open" pendingUntilHydrated disabled={off} onClick={onOpenEvidence}>
              Open the evidence
            </Button>
          ) : null}
        </div>
      ) : null}
      {approval && !approval.enabled && approval.reason ? (
        <p id={reasonId} className="wrap">
          {approval.reason}
        </p>
      ) : null}
      {approval?.message ? <p className="wrap">{approval.message}</p> : null}
      {askingReason ? (
        <div role="group" aria-label="Why skip?">
          <p>Why skip?</p>
          {SKIP_REASONS.map((r) => (
            <Button key={r} contract="DECK.skip" pendingUntilHydrated disabled={off} onClick={() => onReason?.(r)}>
              {SKIP_REASON_LABELS[r]}
            </Button>
          ))}
          <Button contract="DECK.skip.cancel" pendingUntilHydrated disabled={busy} onClick={onCancelReason}>
            Cancel
          </Button>
        </div>
      ) : settling ? null : (
        <div className="deck-card-actions">
          {approval ? (
            <Button
              contract="DECK.approve"
              primary
              trustedOnly
              pendingUntilHydrated
              disabled={off || approval.approving}
              ariaDisabled={!approval.enabled}
              ariaDescribedBy={!approval.enabled && approval.reason ? reasonId : undefined}
              onClick={onApprove}
            >
              {approval.approving ? "Approving…" : "Approve (A)"}
            </Button>
          ) : null}
          <Button contract="DECK.edit" pendingUntilHydrated disabled={off} onClick={onEdit}>
            {keyHints ? `Edit (${keyHints.edit.toUpperCase()})` : "Edit"}
          </Button>
          <Button contract="DECK.skip" pendingUntilHydrated disabled={off} onClick={onSkip}>
            {keyHints ? `Skip (${keyHints.skip.toUpperCase()})` : "Skip"}
          </Button>
          <Button contract="DECK.later" pendingUntilHydrated disabled={off} onClick={onLater}>
            {keyHints ? `Later (${keyHints.later.toUpperCase()})` : "Later"}
          </Button>
          <Button contract="DECK.sequence" pendingUntilHydrated disabled={busy} onClick={onSequence}>
            Show sequence
          </Button>
        </div>
      )}
      </div>
      {brief && (brief.hypothesis || brief.rows.length) ? (
        <div className="ev">
          <p className="eyebrow">Why we think they need you</p>
          {brief.hypothesis ? <p className="hyp wrap">{brief.hypothesis}</p> : null}
          {brief.rows.length ? (
            <ol className="why">
              {brief.rows.map((r) => (
                <li key={r.label} className={r.gap ? "unk" : undefined}>
                  <span className="k">{r.label}</span>
                  <span className="fact wrap">{r.gap ?? r.text}</span>
                  {r.source ? (
                    <a className="src" href={r.source.url} target="_blank" rel="noopener noreferrer">
                      <i aria-hidden="true" />
                      {r.source.label}
                    </a>
                  ) : (
                    <span className="src none">No source yet</span>
                  )}
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      ) : null}
      {children}
    </article>
  );
}
