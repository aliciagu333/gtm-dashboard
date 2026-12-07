/**
 * Blockers panel on Today (SCREENS_SPEC §1 item 2; contract BLOCKER.action). Shown only when
 * something stops sending: headed "Nothing can send yet", one row per item with its status
 * and exactly one action. A failed action shows a plain reason and "Try again".
 */
import type { Blocker, BlockerId, BlockerList } from "@/lib/setup/blockers";
import { Button } from "../ds/Button";

const LINKS: Partial<Record<BlockerId, string>> = {
  setup: "/setup",
  claude_key: "/settings#ai-key-h",
};

export function BlockersPanel({
  blockers,
  failed,
  busy,
  onAction,
}: {
  blockers: BlockerList;
  failed: Partial<Record<BlockerId, string>>;
  busy: BlockerId | null;
  onAction: (id: BlockerId) => void;
}) {
  if (!blockers.heading || blockers.items.length === 0) return null;
  return (
    <section className="card" aria-label={blockers.heading}>
      <h2 id="blockers-h">{blockers.heading}</h2>
      <ul className="blocker-list">
        {blockers.items.map((b) => (
          <BlockerRow key={b.id} item={b} reason={failed[b.id] ?? null} busy={busy === b.id} onAction={onAction} />
        ))}
      </ul>
    </section>
  );
}

function BlockerRow({
  item,
  reason,
  busy,
  onAction,
}: {
  item: Blocker;
  reason: string | null;
  busy: boolean;
  onAction: (id: BlockerId) => void;
}) {
  const href = LINKS[item.id];
  return (
    <li className="blocker">
      <span className="blocker-label wrap">{item.label}</span>
      <span className="status status-amber">
        <span className="status-dot" aria-hidden="true" />
        {item.status}
      </span>
      {reason ? <span className="blocker-reason wrap">{reason}</span> : null}
      {href ? (
        <a className="btn" href={href} data-contract="BLOCKER.action">
          {item.action}
        </a>
      ) : (
        <Button contract="BLOCKER.action" onClick={() => (busy ? undefined : onAction(item.id))}>
          {reason ? "Try again" : item.action}
        </Button>
      )}
    </li>
  );
}
