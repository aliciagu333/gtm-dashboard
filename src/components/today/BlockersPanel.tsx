/**
 * Blockers panel on Today (SCREENS_SPEC §1 item 2; contract BLOCKER.action). Shown only when
 * something stops sending: headed "Nothing can send yet", one row per item with its status
 * and exactly one action. A failed action shows a plain reason and "Try again".
 * BP-12a (GC-A7): while approved emails wait, the send gate's own preconditions (sendBlockers:
 * Gmail, a backup verified in 24 h, legal identity, the sending lock) are listed here too.
 */
import type { Blocker, BlockerId, BlockerList } from "@/lib/setup/blockers";
import { Button } from "../ds/Button";
import type { SendBlocker, SendBlockerKey } from "@/lib/send/gate";

/** One link per send-gate item (where the founder fixes it). */
const SEND_LINKS: Record<SendBlockerKey, { href: string; action: string }> = {
  gmail: { href: "/settings#sending-h", action: "Connect" },
  backup: { href: "/data", action: "Check backups" },
  legal_identity: { href: "/setup?step=legal", action: "Add details" }, // LEGAL_FIX_HREF (kept out of the Today bundle)
  sending_lock: { href: "/settings#sending-h", action: "Open Sending" },
};

/** BP-04b's items already cover Gmail and a never-verified backup; the gate's list adds the rest. */
const COVERED_BY: Partial<Record<SendBlockerKey, BlockerId>> = { gmail: "gmail", backup: "backup" };

const LINKS: Partial<Record<BlockerId, string>> = {
  setup: "/setup",
  claude_key: "/settings#ai-key-h",
};

export function BlockersPanel({
  blockers,
  failed,
  busy,
  onAction,
  sendItems = [],
}: {
  blockers: BlockerList;
  failed: Partial<Record<BlockerId, string>>;
  busy: BlockerId | null;
  onAction: (id: BlockerId) => void;
  sendItems?: SendBlocker[];
}) {
  const shown = new Set(blockers.items.map((b) => b.id));
  const extra = sendItems.filter((x) => {
    const covered = COVERED_BY[x.key];
    return !covered || !shown.has(covered);
  });
  if (blockers.items.length === 0 && extra.length === 0) return null;
  const heading = blockers.heading ?? "Nothing can send yet";
  return (
    <section className="card" aria-label={heading}>
      <h2 id="blockers-h">{heading}</h2>
      <ul className="blocker-list">
        {blockers.items.map((b) => (
          <BlockerRow key={b.id} item={b} reason={failed[b.id] ?? null} busy={busy === b.id} onAction={onAction} />
        ))}
        {extra.map((x) => (
          <li key={`send-${x.key}`} className="blocker">
            <span className="blocker-label wrap">{x.label}</span>
            <span className="status status-amber">
              <span className="status-dot" aria-hidden="true" />
              Not done
            </span>
            <a className="btn" href={SEND_LINKS[x.key].href} data-contract="BLOCKER.action">
              {SEND_LINKS[x.key].action}
            </a>
          </li>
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
