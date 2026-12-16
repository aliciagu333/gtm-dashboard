"use client";

/**
 * BP-25 on Settings: free-source rate limits (SCALE.settings, D581), founder evidence import
 * (EVID.import, F-S2-14) and champion moves to confirm or dismiss (CHAMP.review, F-S2-19).
 */
import { useCallback, useEffect, useId, useState } from "react";
import type { Db } from "@/lib/db/open";
import { Button } from "../ds/Button";
import { NameText } from "../ds/NameText";

const owner = (ws: string) => ({ role: "owner" as const, ws, actorId: null });
const key = (label: string) => `${label}:${crypto.randomUUID()}`;
// Each source's limit is shown in the unit it publishes (Companies House: 600 per 5 minutes;
// EDGAR: 10 a second) and stored per minute (D581).
const HOSTS: Record<string, { label: string; unit: string; perMinute: number }> = {
  "api.company-information.service.gov.uk": { label: "Companies House", unit: "per 5 minutes", perMinute: 1 / 5 },
  "www.sec.gov": { label: "SEC EDGAR", unit: "a second", perMinute: 60 },
};
const hostOf = (h: string) => HOSTS[h] ?? { label: h, unit: "a minute", perMinute: 1 };
const hostLabel = (h: string) => hostOf(h).label;
const toShown = (h: string, perMinute: number) => Math.round(perMinute / hostOf(h).perMinute);

export function ResearchExtras({ db, ws, nowMs }: { db: Db; ws: string; nowMs: () => number }) {
  return (
    <>
      <SourceLimits db={db} ws={ws} />
      <FounderImport db={db} ws={ws} nowMs={nowMs} />
      <ChampionMoves db={db} ws={ws} nowMs={nowMs} />
    </>
  );
}

function SourceLimits({ db, ws }: { db: Db; ws: string }) {
  const [rows, setRows] = useState<{ host: string; max: number; value: string }[]>([]);
  const [status, setStatus] = useState<Record<string, { text: string; error: boolean }>>({});
  const load = useCallback(async () => {
    const m = await import("@/lib/research/source-limits");
    const cur = await m.readSourceLimits(db, ws);
    setRows(
      // One row per source the founder knows by name; the other SEC hosts share EDGAR's ceiling.
      Object.entries(m.PUBLISHED_LIMITS).filter(([host]) => host in HOSTS).map(([host, lim]) => ({
        host,
        max: toShown(host, lim.perMinute),
        value: String(toShown(host, cur[host]?.perMinute ?? lim.perMinute)),
      })),
    );
  }, [db, ws]);
  useEffect(() => {
    void load();
  }, [load]);

  async function onSave(host: string, value: string, max: number) {
    const n = Number(value);
    const m = await import("@/lib/research/source-limits");
    const unit = hostOf(host).unit;
    const perMinute = Math.floor(n * hostOf(host).perMinute);
    if (!Number.isFinite(n) || perMinute < 1) {
      setStatus((s) => ({ ...s, [host]: { text: `Enter a number from ${Math.max(1, Math.ceil(1 / hostOf(host).perMinute))} to ${max} ${unit}.`, error: true } }));
      return;
    }
    const r = await m.saveSourceLimit(db, owner(ws), { host, perMinute, idempotencyId: key("source-limit") });
    setStatus((s) => ({
      ...s,
      [host]: r.ok
        ? { text: `Saved: ${n} ${unit}.`, error: false }
        : { text: r.code === "above_published_limit" ? `The most ${hostLabel(host)} allows is ${max} ${unit}.` : r.message, error: true },
    }));
  }

  return (
    <section aria-labelledby="limits-h">
      <h2 id="limits-h">Your data sources</h2>
      <p className="wrap">How fast research may ask each free public source. You can go slower than the source allows, never faster.</p>
      {rows.map((row, i) => {
        const st = status[row.host];
        const inputId = `limit-${i}`;
        return (
          <div key={row.host} data-contract="SCALE.settings" className="field">
            <label htmlFor={inputId}>
              {hostLabel(row.host)} (requests {hostOf(row.host).unit}, at most {row.max})
            </label>
            <input
              id={inputId}
              type="number"
              min={1}
              value={row.value}
              onChange={(e) => setRows((rs) => rs.map((r) => (r.host === row.host ? { ...r, value: e.target.value } : r)))}
              aria-invalid={st?.error ? true : undefined}
              aria-describedby={st ? `${inputId}-st` : undefined}
            />
            <Button contract="SCALE.settings.save" onClick={() => void onSave(row.host, row.value, row.max)}>
              Save
            </Button>
            {st ? (
              <p id={`${inputId}-st`} className={st.error ? "field-error" : "notice wrap"} role={st.error ? "alert" : "status"}>
                {st.text}
              </p>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}

type Kind = "users" | "waitlist" | "wins" | "losses";
const KIND_LABELS: Record<Kind, string> = { users: "Your users", waitlist: "Your waitlist", wins: "Deals you won", losses: "Deals you lost" };

function FounderImport({ db, ws, nowMs }: { db: Db; ws: string; nowMs: () => number }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("users");
  const [result, setResult] = useState<{ lines: string[]; error: boolean } | null>(null);
  const [evidence, setEvidence] = useState<{ sourceId: string; label: string }[]>([]);
  const id = useId();

  async function onFile(file: File) {
    const text = await file.text();
    const [m, w] = await Promise.all([import("@/lib/imports/founder"), import("@/lib/imports/csv-worker-client")]);
    // The parse runs in a Web Worker so a 50,000-row file never freezes the page (D586).
    const parsed = await w.parseCsvOffMainThread(text);
    const r = await m.importFounderEvidence(db, owner(ws), { kind, fileName: file.name, text, parsed, idempotencyId: key("import"), nowMs: nowMs() });
    if (!r.ok) {
      setResult({ lines: [r.message], error: true });
      return;
    }
    const d = r.data!;
    const lines = [`Imported ${d.imported} ${d.imported === 1 ? "row" : "rows"} as founder evidence.`];
    for (const b of d.bad) lines.push(`Row ${b.row}: ${b.reason}`);
    for (const s of d.skippedSuppressed) lines.push(`Row ${s.row}: skipped, ${s.email} has opted out.`);
    setResult({ lines, error: false });
    const ev = await m.listFounderEvidence(db, ws, { importId: d.importId });
    setEvidence(ev.map((e) => ({ sourceId: e.sourceId, label: e.label })));
  }

  return (
    <section aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Your own evidence</h2>
      <p className="wrap">Add your users, waitlist, wins or losses as a CSV file. They become evidence marked “from you”. Nobody is added as a contact.</p>
      <Button contract="EVID.import" ariaExpanded={open} onClick={() => setOpen((v) => !v)}>
        Import a list
      </Button>
      {open ? (
        <div className="field">
          <label htmlFor={`${id}-kind`}>What is this list?</label>
          <select id={`${id}-kind`} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            {(Object.keys(KIND_LABELS) as Kind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
          <label htmlFor={`${id}-file`}>CSV file</label>
          <input id={`${id}-file`} type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />
        </div>
      ) : null}
      {result ? (
        <ul role={result.error ? "alert" : "status"} className="wrap">
          {result.lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      ) : null}
      {evidence.length ? (
        <ul aria-label="Imported evidence">
          {evidence.map((e) => (
            <li key={e.sourceId} className="wrap">
              <NameText text={e.label} /> (source: founder)
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

interface Move {
  id: string;
  person: string;
  from: string | null;
  to: string;
  status: "new" | "confirmed" | "dismissed";
}

function ChampionMoves({ db, ws, nowMs }: { db: Db; ws: string; nowMs: () => number }) {
  const [moves, setMoves] = useState<Move[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await db.query<{ id: string; person: string; from: string | null; to: string; status: Move["status"] }>(
      `select id, person_name as person, from_domain as "from", to_domain as "to", status
         from champion_moves where workspace_id = $1 and status <> 'dismissed' order by created_at desc limit 50`,
      [ws],
    );
    setMoves(r.rows);
  }, [db, ws]);
  useEffect(() => {
    void load();
  }, [load]);
  if (moves.length === 0) return null;

  async function onConfirm(m: Move) {
    const c = await import("@/lib/research/champions");
    const r = await c.confirmMove(db, owner(ws), { moveId: m.id, idempotencyId: key("champ-confirm"), nowMs: nowMs() });
    setMsg(r.ok ? (r.data?.topPriority ? `Confirmed. ${m.to} is now top priority.` : `Confirmed. ${m.to} is in your accounts.`) : r.message);
    await load();
  }
  async function onDismiss(m: Move) {
    const c = await import("@/lib/research/champions");
    const r = await c.dismissMove(db, owner(ws), { moveId: m.id, idempotencyId: key("champ-dismiss") });
    setMsg(r.ok ? "Dismissed." : r.message);
    await load();
  }

  return (
    <section aria-labelledby="champ-h">
      <h2 id="champ-h">Champions who moved</h2>
      <ul>
        {moves.map((m) => (
          <li key={m.id} className="wrap">
            <NameText text={m.person} /> moved {m.from ? `from ${m.from} ` : ""}to {m.to}
            {m.status === "confirmed" ? (
              <span> (confirmed)</span>
            ) : (
              <span className="stack">
                <Button contract="CHAMP.review" onClick={() => void onConfirm(m)}>
                  Confirm move
                </Button>
                <Button contract="CHAMP.dismiss" onClick={() => void onDismiss(m)}>
                  Dismiss
                </Button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {msg ? (
        <p role="status" className="notice wrap">
          {msg}
        </p>
      ) : null}
    </section>
  );
}
