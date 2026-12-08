"use client";

/**
 * Accounts → hard bounces (BP-13, F-S4-16, GC-C3; contract row BOUNCE.suggest). A hard bounce
 * made the address invalid for good and stopped that person's emails. For each, the Owner is
 * offered another contact at the same account (suggestOtherContact); "Use {name} instead"
 * re-creates the stopped emails for them as drafts (useOtherContact, through the action
 * wrapper), so the new email needs the Owner's approval again. Shows nothing without a bounce.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { Button } from "@/components/ds/Button";
import { BOUNCE_MESSAGES, suggestOtherContact, useOtherContact as switchToOtherContact } from "@/lib/bounces/record";

interface Bounced {
  personId: string;
  name: string;
  company: string;
  other: { personId: string; name: string } | null;
  /** The other contact already has the new drafts (pressed earlier). */
  switched: string | null;
}

async function loadBounced(db: Db, ws: string): Promise<Bounced[]> {
  const r = await db.query<{ id: string; name: string; company: string | null }>(
    `select p.id, p.name, a.name as company from people p left join accounts a on a.id = p.account_id
      where p.workspace_id = $1 and p.email_status = 'invalid'
        and exists (select 1 from sequence_steps st where st.person_id = p.id and st.cancel_reason = 'hard_bounce')
      order by p.name, p.id`,
    [ws],
  );
  const out: Bounced[] = [];
  for (const p of r.rows) {
    const done = await db.query<{ name: string }>(
      `select o.name from people p join people o on o.account_id = p.account_id and o.id <> p.id
        where p.id = $1 and exists (select 1 from sequence_steps st where st.person_id = o.id and st.idempotency_key like 'bounce-other:%')
        limit 1`,
      [p.id],
    );
    out.push({
      personId: p.id,
      name: p.name,
      company: p.company ?? "",
      other: done.rows[0] ? null : await suggestOtherContact(db, ws, p.id),
      switched: done.rows[0]?.name ?? null,
    });
  }
  return out;
}

export function BouncePanel({ db, ctx }: { db: Db; ctx: ActionContext }) {
  const [items, setItems] = useState<Bounced[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const load = useCallback(async () => setItems(await loadBounced(db, ctx.ws)), [db, ctx.ws]);
  useEffect(() => {
    void load();
  }, [load]);

  const onUseOther = async (b: Bounced) => {
    if (busy.current || !b.other) return;
    busy.current = true;
    try {
      const r = await switchToOtherContact(db, ctx, { personId: b.personId, otherPersonId: b.other.personId, idempotencyId: `bounce.use_other:${crypto.randomUUID()}` });
      if (!r.ok) setError(r.message);
      else {
        setError(null);
        await load();
      }
    } finally {
      busy.current = false;
    }
  };

  if (!items || items.length === 0) return null;
  return (
    <section aria-labelledby="bounce-h">
      <h2 id="bounce-h">Emails that bounced</h2>
      <ul className="stack">
        {items.map((b) => (
          <li key={b.personId} className="card stack">
            <p className="wrap">
              <strong>{`Email bounced: ${b.name}`}</strong>
              {b.company ? ` at ${b.company}` : ""}
            </p>
            <p className="note wrap">This address doesn&apos;t work, so their emails are stopped for good.</p>
            {b.switched ? (
              <p className="wrap">{`${b.switched}'s new email needs your approval.`}</p>
            ) : b.other ? (
              <div className="action-row">
                <Button contract="BOUNCE.suggest" primary onClick={() => void onUseOther(b)}>
                  {`Use ${b.other.name} instead`}
                </Button>
              </div>
            ) : (
              <p className="wrap">{BOUNCE_MESSAGES.none}</p>
            )}
          </li>
        ))}
      </ul>
      {error ? <p className="field-error wrap">{error}</p> : null}
    </section>
  );
}
