"use client";
/**
 * Agency screens (BP-33, F-S8, F-S9-07): the cross-client list with a new-client form and a client's
 * weekly report (/agency), the usage statement and invoice (/agency/billing), the guest's sign-off
 * page (/signoff), and three Settings sections: sign-off shares, what the client sees, and the
 * Owner's compliance-review switch. Every state change goes through the action wrapper (the library
 * functions below); the guest page writes only to the shared Drive file.
 */
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { runAction } from "@/lib/db/action";
import type { AgencyEnv } from "@/lib/app/agency-e2e";
import { createClientWorkspace, loadAttention, INVOICE_SETTINGS_FILE, type AttentionRow } from "@/lib/agency/org";
import { sendBlockedReasons, SEND_BLOCK_MESSAGES, type SendBlockReason } from "@/lib/agency/gates";
import { buildClientReport, readHiddenCategories, setHiddenCategories, REPLY_CATEGORIES, CATEGORY_LABELS, UNHIDEABLE, type ClientReport } from "@/lib/agency/report";
import { buildStatement, statementCsv, type FeeLine, type Statement } from "@/lib/agency/billing";
import {
  createSignoffShare,
  openSignoff,
  submitDecisions,
  collectDecisions,
  revokeSignoff,
  extendSignoff,
  listShares,
  ITEM_LABELS,
  SIGNOFF_ITEMS,
  WRONG_ACCOUNT_MESSAGE,
  EXPIRED_MESSAGE,
  NOTE_MAX,
  type SignoffItem,
  type Decision,
} from "@/lib/agency/signoff";
import { readComplianceRequired, setComplianceRequired } from "@/lib/agency/compliance";
import { chooseApprover } from "@/lib/shared/setup";

const NO_DRIVE = "Agency workspaces open once your agency folder is shared on Google Drive.";

/** One sentence for every send block, so the screen says "Nothing can send yet" once. */
function blockSentence(reasons: SendBlockReason[]): string | null {
  if (reasons.length === 0) return null;
  const tails = reasons.map((r) => SEND_BLOCK_MESSAGES[r].replace(/^Nothing can send yet: /, "").replace(/\.$/, ""));
  return `Nothing can send yet: ${tails.join(", and ")}.`;
}

const tableExists = async (db: Pick<Db, "query">, t: string) =>
  (await db.query<{ ok: boolean }>("select to_regclass($1) is not null as ok", [`public.${t}`])).rows[0]?.ok === true;
async function countOf(db: Pick<Db, "query">, t: string, where: string, ws: string): Promise<number> {
  if (!(await tableExists(db, t))) return 0;
  try {
    return Number((await db.query<{ n: number }>(`select count(*)::int as n from ${t} where workspace_id = $1 ${where}`, [ws])).rows[0].n);
  } catch {
    return 0;
  }
}

async function clientReport(db: Db, ws: string): Promise<ClientReport> {
  const sends = await countOf(db, "sends", "", ws);
  const meetings = await countOf(db, "meetings", "", ws);
  const replies: { category: string; count: number }[] = [];
  if (await tableExists(db, "replies")) {
    try {
      const r = await db.query<{ c: string; n: number }>("select category as c, count(*)::int as n from replies where workspace_id = $1 group by category", [ws]);
      for (const x of r.rows) if (x.c) replies.push({ category: x.c, count: Number(x.n) });
    } catch {
      // A replies table without categories yet: the report shows no reply breakdown.
    }
  }
  return buildClientReport({ workspaceId: ws, sends, meetings, replies, lessons: [] }, { hiddenCategories: await readHiddenCategories(db, ws) });
}

const countsLine = (r: AttentionRow) =>
  `${r.approvalsWaiting} ${r.approvalsWaiting === 1 ? "approval" : "approvals"} waiting · ${r.replies} ${r.replies === 1 ? "reply" : "replies"} · ${r.risks} ${r.risks === 1 ? "risk" : "risks"}`;

export function AgencyHome({ db, ctx, env, nowMs, onSeatChanged }: { db: Db; ctx: ActionContext; env: AgencyEnv | null; nowMs: () => number; onSeatChanged: () => Promise<void> }) {
  const [rows, setRows] = useState<AttentionRow[]>([]);
  const [open, setOpen] = useState<AttentionRow | null>(null);
  const [report, setReport] = useState<ClientReport | null>(null);
  const [block, setBlock] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [clientName, setClientName] = useState("");
  const [founder, setFounder] = useState("");
  const [busy, setBusy] = useState(false);
  const drive = env?.drive ?? null;
  const agency = env?.agency ?? null;

  const reload = useCallback(async () => {
    if (drive && agency) setRows(await loadAttention(drive, { agencyFolderId: agency.folderId }));
    const managed = (await db.query<{ a: boolean }>("select agency_managed as a from workspaces where id = $1", [ctx.ws])).rows[0]?.a;
    setBlock(managed ? blockSentence(await sendBlockedReasons(db, ctx.ws)) : null);
  }, [db, ctx.ws, drive, agency]);
  useEffect(() => {
    void reload();
  }, [reload]);

  if (!drive || !agency) {
    return (
      <>
        <h1>Agency</h1>
        <p className="wrap">{NO_DRIVE}</p>
      </>
    );
  }

  const onCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatus(null);
    const email = founder.trim().toLowerCase();
    if (!clientName.trim()) return setError("Enter the client's name.");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return setError("Enter the founder's Google email, like name@company.com.");
    setBusy(true);
    try {
      await createClientWorkspace(drive, { agency, clientName, founderEmail: email, nowMs: nowMs() });
      // The workspace on this device becomes the client's: agency-managed, with the founder's Owner seat waiting.
      const managed = (await db.query<{ a: boolean }>("select agency_managed as a from workspaces where id = $1", [ctx.ws])).rows[0]?.a;
      if (!managed && ctx.role === "owner") {
        const seat = await chooseApprover(db, ctx, { choice: "someone_else", email, nowMs: nowMs() });
        if (!seat.ok) return setError(seat.message);
        const m = await runAction(db, { ...ctx, role: "admin" }, {
          name: "agency.client.new",
          idempotencyId: `agency.client.new:${ctx.ws}`,
          allowRoles: ["owner", "admin"],
          subject: ctx.ws,
          run: async (tx) => {
            await tx.query("update workspaces set agency_managed = true where id = $1", [ctx.ws]);
            return null;
          },
        });
        if (!m.ok) return setError(m.message);
        await onSeatChanged();
      }
      setClientName("");
      setFounder("");
      setStatus("Client workspace created. The founder gets the folder from Google Drive.");
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The client workspace wasn't created. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (open) {
    return (
      <>
        <h1 className="wrap">{open.clientName} client workspace</h1>
        <p className="wrap">{countsLine(open)}</p>
        <p className="wrap">{open.label}</p>
        <button
          type="button"
          data-contract="REPORT.open"
          onClick={async () => {
            setReport(await clientReport(db, ctx.ws));
          }}
        >
          Open weekly report
        </button>
        {report ? (
          <section aria-label="Weekly report" className="card">
            <h2>Weekly report</h2>
            <p className="wrap">{report.text}</p>
            {report.replies.length > 0 ? (
              <ul>
                {report.replies.map((r) => (
                  <li key={r.category}>
                    {CATEGORY_LABELS[r.category as keyof typeof CATEGORY_LABELS] ?? r.category}: {r.count}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}
        <p>
          <button type="button" onClick={() => { setOpen(null); setReport(null); }}>
            All clients
          </button>
        </p>
      </>
    );
  }

  return (
    <>
      <h1>Agency</h1>
      {block ? <p className="notice wrap">{block}</p> : null}
      <section aria-labelledby="attn-h">
        <h2 id="attn-h">Clients</h2>
        {rows.length === 0 ? <p>No client workspaces yet.</p> : null}
        <ul className="plain-list">
          {rows.map((r) => (
            <li key={r.clientId}>
              <button type="button" className="row-button" data-contract="ATTN.open" onClick={() => setOpen(r)}>
                <span className="wrap">{r.clientName}</span> <span>{countsLine(r)}</span> <span className="wrap">{r.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <form data-contract="AGENCY.client.new" onSubmit={onCreate} aria-labelledby="new-client-h">
        <h2 id="new-client-h">New client workspace</h2>
        <label>
          Client name
          <input value={clientName} onChange={(e) => setClientName(e.target.value)} maxLength={80} />
        </label>
        <label>
          Founder email
          <input type="email" value={founder} onChange={(e) => setFounder(e.target.value)} autoComplete="off" />
        </label>
        <p className="wrap">The founder joins as Owner on their own device. Only they approve sends.</p>
        <button type="submit" disabled={busy}>
          Create
        </button>
      </form>
      {error ? <p role="alert" className="field-error wrap">{error}</p> : null}
      {status ? <p role="status" className="wrap">{status}</p> : null}
    </>
  );
}

function monthOf(ms: number, tz: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit" }).formatToParts(ms);
  return `${parts.find((p) => p.type === "year")?.value}-${parts.find((p) => p.type === "month")?.value}`;
}

export function AgencyBilling({ db, ctx, env, nowMs, zone }: { db: Db; ctx: ActionContext; env: AgencyEnv | null; nowMs: () => number; zone: string }) {
  const [st, setSt] = useState<Statement | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      if (!env?.agency) return;
      try {
        const rows = await loadAttention(env.drive, { agencyFolderId: env.agency.folderId });
        const inv = (await env.drive.listChildren(env.agency.folderId)).find((f) => f.name === INVOICE_SETTINGS_FILE);
        let feeLines: FeeLine[] = [];
        if (inv) {
          const j = JSON.parse((await env.drive.getFile(inv.id)).content) as { feeLines?: FeeLine[] };
          feeLines = Array.isArray(j.feeLines) ? j.feeLines : [];
        }
        const runs = await countOf(db, "agent_runs", "", ctx.ws);
        const ai = Number(
          (await db.query<{ s: number }>("select coalesce(sum(coalesce(settled_usd, reserved_usd)), 0)::float8 as s from cost_ledger where workspace_id = $1", [ctx.ws])).rows[0].s,
        );
        setSt(
          buildStatement({
            client: rows[0]?.clientName ?? "client",
            month: monthOf(nowMs(), zone),
            tz: zone,
            meter: { sends: await countOf(db, "sends", "", ctx.ws), researchRuns: runs, meetings: await countOf(db, "meetings", "", ctx.ws), aiCostUsd: ai },
            feeLines,
            existing: [],
          }),
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : "The statement couldn't be made. Try again.");
      }
    })();
  }, [db, ctx.ws, env, nowMs, zone]);

  const onDownload = () => {
    if (!st) return;
    const url = URL.createObjectURL(new Blob([statementCsv(st)], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${st.number}-${st.revision}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <h1>Billing</h1>
      {!env?.agency ? <p className="wrap">{NO_DRIVE}</p> : null}
      {error ? <p role="alert" className="field-error wrap">{error}</p> : null}
      {st ? (
        <section data-contract="BILL.statement" aria-labelledby="bill-h" className="card">
          <h2 id="bill-h" className="wrap">
            Statement {st.number} ({st.revision}), {st.month}
          </h2>
          <dl>
            <dt>Emails sent</dt>
            <dd>{st.usage.sends}</dd>
            <dt>Research runs</dt>
            <dd>{st.usage.researchRuns}</dd>
            <dt>Meetings</dt>
            <dd>{st.usage.meetings}</dd>
            <dt>AI cost</dt>
            <dd>
              ${st.aiCostUsd.toFixed(2)}, <span>{st.aiCostNote}</span>
            </dd>
          </dl>
          {st.lines.length > 0 ? (
            <ul>
              {st.lines.map((l) => (
                <li key={l.id} className="wrap">
                  {l.label}: ${l.amountUsd.toFixed(2)}
                </li>
              ))}
            </ul>
          ) : (
            <p>No fee lines yet.</p>
          )}
          <p>Total: ${st.totalUsd.toFixed(2)}</p>
          <p className="wrap">You send the invoice to your client yourself.</p>
          <button type="button" onClick={onDownload}>
            Download invoice
          </button>
        </section>
      ) : null}
    </>
  );
}

type Choice = { verdict: "approve" | "reject" | null; note: string };

export function SignoffGuest({ env }: { env: AgencyEnv | null }) {
  const [state, setState] = useState<"loading" | "open" | "wrong" | "expired" | "done">("loading");
  const [items, setItems] = useState<{ item: SignoffItem; label: string }[]>([]);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [error, setError] = useState<string | null>(null);
  const [fileId, setFileId] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const id = env?.guestFileId ?? new URLSearchParams(window.location.search).get("f");
      setFileId(id);
      if (!env?.drive || !id) return setState("wrong");
      try {
        const s = await openSignoff(env.drive, { fileId: id });
        setItems(s.items);
        setChoices(Object.fromEntries(s.items.map((i) => [i.item, { verdict: null, note: "" }])));
        setState(s.expired ? "expired" : "open");
      } catch {
        // Drive answers 404 to anyone the file was not shared with.
        setState("wrong");
      }
    })();
  }, [env]);

  const set = (item: string, c: Partial<Choice>) => setChoices((x) => ({ ...x, [item]: { ...x[item], ...c } }));
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (items.some((i) => !choices[i.item]?.verdict)) return setError("Choose approve or reject for each item.");
    const ds: Decision[] = items.map((i) => ({ item: i.item, verdict: choices[i.item].verdict as "approve" | "reject", note: choices[i.item].note }));
    try {
      await submitDecisions(env!.drive, { fileId: fileId!, decisions: ds });
      setState("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Your decisions weren't saved. Try again.");
    }
  };

  return (
    <main>
      <h1>Sign-off</h1>
      {state === "loading" ? <p>Opening the sign-off…</p> : null}
      {state === "wrong" ? (
        <>
          <p className="wrap">{WRONG_ACCOUNT_MESSAGE}</p>
          <p className="wrap">Sign in with the Google account the agency shared it with.</p>
        </>
      ) : null}
      {state === "expired" ? <p className="wrap">{EXPIRED_MESSAGE}</p> : null}
      {state === "done" ? <p className="wrap">Thank you. The agency sees your decisions next time they open the workspace.</p> : null}
      {state === "open" ? (
        <form onSubmit={onSubmit}>
          <p className="wrap">Approve or reject each item. A note is optional.</p>
          <button type="button" onClick={() => items.forEach((i) => set(i.item, { verdict: "approve" }))}>
            Approve all
          </button>
          {items.map((i) => (
            <fieldset key={i.item} data-contract="SIGNOFF.decide">
              <legend className="wrap">{i.label}</legend>
              <label>
                <input type="radio" name={`v-${i.item}`} checked={choices[i.item]?.verdict === "approve"} onChange={() => set(i.item, { verdict: "approve" })} />
                Approve
              </label>
              <label>
                <input type="radio" name={`v-${i.item}`} checked={choices[i.item]?.verdict === "reject"} onChange={() => set(i.item, { verdict: "reject" })} />
                Reject
              </label>
              <label>
                Note (optional)
                <textarea maxLength={NOTE_MAX} value={choices[i.item]?.note ?? ""} onChange={(e) => set(i.item, { note: e.target.value })} />
              </label>
            </fieldset>
          ))}
          {error ? <p role="alert" className="field-error wrap">{error}</p> : null}
          <button type="submit">Submit</button>
        </form>
      ) : null}
    </main>
  );
}

const dateText = (ms: number, zone: string) => new Intl.DateTimeFormat("en-US", { timeZone: zone, dateStyle: "medium" }).format(ms);

export function SignoffSettings({ db, ctx, env, nowMs, zone }: { db: Db; ctx: ActionContext; env: AgencyEnv | null; nowMs: () => number; zone: string }) {
  const [shares, setShares] = useState<Awaited<ReturnType<typeof listShares>>>([]);
  const [guest, setGuest] = useState("");
  const [pick, setPick] = useState<Record<SignoffItem, boolean>>({ icp: true, account_sample: true, message_angles: true });
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [logged, setLogged] = useState(false);

  const reload = useCallback(async () => {
    setShares(await listShares(db, ctx.ws));
    setLogged((await db.query<{ s: string | null }>("select signoff_logged_at::text as s from workspaces where id = $1", [ctx.ws])).rows[0]?.s != null);
  }, [db, ctx.ws]);
  useEffect(() => {
    (async () => {
      // Pick up any guest decisions waiting in the shared files, then show the list.
      if (env?.drive) {
        for (const s of await listShares(db, ctx.ws)) {
          if (s.revoked) continue;
          const f = await db.query<{ f: string }>("select file_id as f from signoff_shares where id = $1", [s.id]);
          await collectDecisions(db, env.drive, { fileId: f.rows[0].f, nowMs: nowMs() }).catch(() => null);
        }
      }
      await reload();
    })();
  }, [db, ctx.ws, env, nowMs, reload]);

  const canManage = ctx.role === "owner" || ctx.role === "admin";
  const onCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatus(null);
    if (!env?.drive) return setError(NO_DRIVE);
    const items = SIGNOFF_ITEMS.filter((i) => pick[i]);
    const r = await createSignoffShare(env.drive, db, ctx, { guestEmail: guest, items, nowMs: nowMs() });
    if (!r.ok) return setError(r.message);
    setGuest("");
    setStatus(`Shared with ${guest.trim().toLowerCase()}. Tell them to open it from Google Drive.`);
    await reload();
  };
  const onChange = async (kind: "extend" | "revoke", shareId: string) => {
    setError(null);
    if (!env?.drive) return setError(NO_DRIVE);
    const r = kind === "extend" ? await extendSignoff(db, env.drive, ctx, { shareId, nowMs: nowMs() }) : await revokeSignoff(db, env.drive, ctx, { shareId, nowMs: nowMs() });
    if (!r.ok) return setError(r.message);
    setStatus(kind === "extend" ? "Sign-off extended by 30 days." : "Access removed. The guest can no longer open it.");
    await reload();
  };

  return (
    <section aria-labelledby="signoff-h">
      <h2 id="signoff-h">Client sign-off</h2>
      <p className="wrap">{logged ? "Sign-off is logged." : "Sign-off is not logged yet. Nothing sends until it is."}</p>
      {canManage ? (
        <form data-contract="SIGNOFF.create" onSubmit={onCreate}>
          <label>
            Guest email
            <input type="email" value={guest} onChange={(e) => setGuest(e.target.value)} autoComplete="off" />
          </label>
          <fieldset>
            <legend>What they sign off</legend>
            {SIGNOFF_ITEMS.map((i) => (
              <label key={i}>
                <input type="checkbox" checked={pick[i]} onChange={(e) => setPick((p) => ({ ...p, [i]: e.target.checked }))} />
                {ITEM_LABELS[i]}
              </label>
            ))}
          </fieldset>
          <p className="wrap">Google Drive shares it with that address only. The link stops working after 30 days.</p>
          <button type="submit">Ask for sign-off</button>
        </form>
      ) : null}
      {shares.length > 0 ? (
        <ul className="plain-list">
          {shares.map((s) => (
            <li key={s.id} className="wrap">
              {s.guest} · {s.revoked ? "access removed" : s.expires_ms < nowMs() ? `expired ${dateText(s.expires_ms, zone)}` : `expires ${dateText(s.expires_ms, zone)}`}
              {!s.revoked && canManage ? (
                <>
                  {" "}
                  <button type="button" data-contract="SIGNOFF.extend" onClick={() => void onChange("extend", s.id)}>
                    Extend 30 days
                  </button>{" "}
                  <button type="button" data-contract="SIGNOFF.revoke" onClick={() => void onChange("revoke", s.id)}>
                    Remove access
                  </button>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <p role="alert" className="field-error wrap">{error}</p> : null}
      {status ? <p role="status" className="wrap">{status}</p> : null}
    </section>
  );
}

export function ClientViewSettings({ db, ctx }: { db: Db; ctx: ActionContext }) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void readHiddenCategories(db, ctx.ws).then(setHidden);
  }, [db, ctx.ws]);
  const fixed = (c: string) => (UNHIDEABLE as readonly string[]).includes(c);
  const onToggle = async (c: string, hide: boolean) => {
    setError(null);
    setStatus(null);
    const before = hidden;
    const next = hide ? [...new Set([...hidden, c])] : hidden.filter((x) => x !== c);
    // The box shows the choice at once; it goes back if saving is refused.
    setHidden(next);
    const r = await setHiddenCategories(db, ctx, { categories: next });
    if (!r.ok) {
      setHidden(before);
      return setError(r.message);
    }
    setStatus("Saved.");
  };
  return (
    <section aria-labelledby="client-view-h">
      <h2 id="client-view-h">What the client sees</h2>
      <fieldset data-contract="AGENCY.hide">
        <legend className="wrap">Hide these reply types from the client&rsquo;s weekly report</legend>
        {REPLY_CATEGORIES.map((c) => (
          <label key={c}>
            <input type="checkbox" checked={!fixed(c) && hidden.includes(c)} disabled={fixed(c)} onChange={(e) => void onToggle(c, e.target.checked)} />
            {CATEGORY_LABELS[c]}
          </label>
        ))}
        <p className="wrap">Opt-outs, unsubscribes and bounces always show.</p>
      </fieldset>
      {error ? <p role="alert" className="field-error wrap">{error}</p> : null}
      {status ? <p role="status">{status}</p> : null}
    </section>
  );
}

export function ComplianceToggle({ db, ctx }: { db: Db; ctx: ActionContext }) {
  const [on, setOn] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void readComplianceRequired(db, ctx.ws).then(setOn);
  }, [db, ctx.ws]);
  if (ctx.role !== "owner") return null;
  const onClick = async () => {
    setError(null);
    setStatus(null);
    const r = await setComplianceRequired(db, ctx, !on);
    if (!r.ok) return setError(r.message);
    setOn(!on);
    setStatus("Saved.");
  };
  return (
    <section aria-labelledby="comply-h" data-contract="COMPLY.toggle">
      <h2 id="comply-h">Compliance review</h2>
      <p className="wrap">When on, a flagged reviewer marks each draft &ldquo;Claims OK&rdquo; before you can approve it.</p>
      <button type="button" role="switch" aria-checked={on} className="notif-switch" onClick={() => void onClick()}>
        Review claims before approval
      </button>
      {error ? <p role="alert" className="field-error wrap">{error}</p> : null}
      {status ? <p role="status">{status}</p> : null}
    </section>
  );
}
