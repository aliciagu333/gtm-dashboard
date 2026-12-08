"use client";

/**
 * Account owner picker (BP-32 step 6, F-S8-07b, contract ACCT.owner): reassigning moves the account,
 * its open tasks and history, and routes its replies to the new owner. Owner and Admin only.
 */
import { useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";

export interface Teammate {
  userId: string;
  label: string;
}

export function OwnerPicker({ db, ctx, accountId, current, teammates, onChanged }: { db: Db; ctx: ActionContext; accountId: string; current: string; teammates: Teammate[]; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listId = `owner-list-${accountId}`;
  const pick = async (t: Teammate) => {
    setOpen(false);
    const { reassignAccounts } = await import("@/lib/shared/ownership");
    const r = await reassignAccounts(db, ctx, { accountIds: [accountId], toUserId: t.userId });
    if (!r.ok) setError(r.message);
    else {
      setError(null);
      onChanged();
    }
  };
  return (
    <span className="owner-picker">
      <button type="button" className="btn" data-contract="ACCT.owner" aria-haspopup="listbox" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((v) => !v)}>
        {current || "No owner"} <span className="sr-only">: change owner</span>
      </button>
      {open ? (
        <ul id={listId} role="listbox" aria-label="Assign to" className="switcher-list">
          {teammates.map((t) => (
            <li key={t.userId} role="option" aria-selected={false} tabIndex={0} onClick={() => void pick(t)} onKeyDown={(e) => e.key === "Enter" && void pick(t)}>
              {t.label}
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <span className="field-error wrap">{error}</span> : null}
    </span>
  );
}
