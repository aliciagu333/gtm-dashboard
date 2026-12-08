"use client";

/**
 * Settings → Do-not-contact (BP-13, F-S4-06; contract rows SUPP.add, SUPP.import, SUPP.export).
 * Owner only. Every change goes through src/lib/suppression/list.ts (the action wrapper): adding
 * a person, an address or a whole domain; a CSV import that is previewed first (formulas shown as
 * text, never run; the preview writes nothing); and a safe CSV download. Opening the screen, with
 * any URL, changes nothing (UI-28).
 *
 * Addresses are stored as codes only. The list names what this workspace still knows (people,
 * accounts, domains typed here) and, for this visit, the addresses the Owner just added.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { DriveTransport } from "@/lib/backup/drive";
import type { ImportPreview, ListEntry } from "@/lib/suppression/list";
import { Button } from "@/components/ds/Button";
import { FieldError } from "@/components/ds/FieldError";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const REASON_WORDS: Record<string, string> = {
  dnc_manual: "Added by you",
  import: "Imported",
  hard_bounce: "Email bounced",
  unsubscribe_link: "Unsubscribed",
  reply_opt_out: "Asked to stop",
  not_interested: "Not interested",
};

interface Row extends ListEntry {
  key: string;
}

async function loadRows(db: Db, ws: string, typed: readonly string[]): Promise<Row[]> {
  const [{ listEntries }, { emailHash }] = await Promise.all([import("@/lib/suppression/list"), import("@/lib/suppression/hash")]);
  const entries = await listEntries(db, ws);
  // listEntries reads suppression_global in this order first; name the addresses added this visit.
  const hashes = (await db.query<{ e: string | null }>("select email_hash as e from suppression_global order by first_seen_at desc, id")).rows;
  const typedByHash = new Map<string, string>();
  for (const t of typed) typedByHash.set(await emailHash(db, t), t);
  let optIndex = 0;
  return entries.map((e, i) => {
    let email = e.email;
    if (e.list === "opt_out") {
      const h = hashes[optIndex++]?.e ?? null;
      if (!email && h && typedByHash.has(h)) email = typedByHash.get(h) ?? null;
    }
    return { ...e, email, key: `${e.list}:${i}` };
  });
}

const label = (r: Row): string => r.person ?? r.email ?? (r.domain ? `Everyone at ${r.domain}` : "An address kept as a code only");

export function SuppressionPanel({ db, ctx, getDrive }: { db: Db; ctx: ActionContext; getDrive: () => DriveTransport | null }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [typed, setTyped] = useState<string[]>([]);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const busy = useRef(false);

  const reload = useCallback(async (t: readonly string[]) => setRows(await loadRows(db, ctx.ws, t)), [db, ctx.ws]);
  useEffect(() => {
    void reload([]);
  }, [reload]);

  const act = async (fn: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await fn();
    } finally {
      busy.current = false;
    }
  };

  const onAdd = () =>
    act(async () => {
      setStatus(null);
      const v = value.trim();
      const kind = UUID.test(v) ? "person" : v.includes("@") ? "email" : "domain";
      const { addEntry } = await import("@/lib/suppression/list");
      const r = await addEntry(db, ctx, { kind, value: v }, { drive: getDrive() });
      if (!r.ok) {
        setError(r.message);
        return;
      }
      setError(null);
      if (r.data?.already) {
        setStatus(`${v} is already on the list.`);
        return;
      }
      const next = kind === "email" ? [...typed, v.toLowerCase()] : typed;
      setTyped(next);
      setValue("");
      setStatus(`Added ${v}. They won't be contacted again.`);
      await reload(next);
    });

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const { previewImport } = await import("@/lib/suppression/list");
    setStatus(null);
    setPreview(previewImport(await file.text()));
  };

  const onConfirm = () =>
    act(async () => {
      if (!preview) return;
      const { confirmImport } = await import("@/lib/suppression/list");
      const r = await confirmImport(db, ctx, preview, { drive: getDrive() });
      if (!r.ok) {
        setStatus(r.message);
        return;
      }
      const next = [...typed, ...preview.accepted.filter((a) => a.kind === "email").map((a) => a.value)];
      setTyped(next);
      setPreview(null);
      setImportOpen(false);
      setStatus(`${r.data?.added ?? 0} added to your opt-out list.`);
      await reload(next);
    });

  const onExport = () =>
    act(async () => {
      const { exportCsv } = await import("@/lib/suppression/list");
      const r = await exportCsv(db, ctx);
      if (!r.ok || r.data === null || r.data === undefined) {
        setStatus(r.ok ? "Nothing to download." : r.message);
        return;
      }
      const url = URL.createObjectURL(new Blob([r.data], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "do-not-contact.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

  const optOut = rows?.filter((r) => r.list === "opt_out") ?? [];
  const dnc = rows?.filter((r) => r.list === "do_not_contact") ?? [];

  return (
    <section aria-labelledby="supp-h" id="suppression">
      <h2 id="supp-h">Do-not-contact</h2>
      <p className="wrap">People on this list are never contacted again, by any workspace. Nobody is ever taken off it.</p>
      <div className="field">
        <label htmlFor="supp-add">Person, email or domain</label>
        <input
          id="supp-add"
          type="text"
          value={value}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "supp-add-error" : undefined}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
        />
        {error ? <FieldError fieldId="supp-add" message={error} /> : null}
      </div>
      <div className="action-row">
        <Button contract="SUPP.add" primary onClick={() => void onAdd()}>
          Add to do-not-contact
        </Button>
        <Button contract="SUPP.import" ariaExpanded={importOpen} ariaControls="supp-import" onClick={() => setImportOpen((o) => !o)}>
          Import a list
        </Button>
        <Button contract="SUPP.export" onClick={() => void onExport()}>
          Download the list
        </Button>
      </div>
      {importOpen ? (
        <div id="supp-import" className="stack">
          <div className="field">
            <label htmlFor="supp-file">CSV file, one email address or domain per row</label>
            <input id="supp-file" type="file" accept=".csv,text/csv" onChange={(e) => void onFile(e.target.files?.[0])} />
          </div>
          {preview ? (
            <div className="stack">
              <p className="wrap">{`${preview.accepted.length} accepted`}</p>
              <p className="wrap">{`${preview.rejected.length} rejected`}</p>
              {preview.rejected.length > 0 ? (
                <ul aria-label="Rows not imported">
                  {preview.rejected.map((r) => (
                    <li key={r.line} className="wrap">
                      <span>{`Row ${r.line}: `}</span>
                      <code>{r.value}</code>
                      <span>{` · ${r.reason}`}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="action-row">
                <Button contract="SUPP.import" primary disabled={preview.accepted.length === 0} onClick={() => void onConfirm()}>
                  Confirm import
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      {status ? (
        <p className="wrap" role="status">
          {status}
        </p>
      ) : null}
      {rows === null ? (
        <p className="note">Loading the list…</p>
      ) : (
        <>
          <h3 id="supp-optout-h">Opt-out list</h3>
          {optOut.length === 0 ? <p className="note wrap">No one yet.</p> : null}
          <ul aria-labelledby="supp-optout-h">
            {optOut.map((r) => (
              <li key={r.key} className="wrap">
                <span>{label(r)}</span>
                {r.person && r.email ? <span className="note">{` ${r.email}`}</span> : null}
                <span className="note">{` · ${REASON_WORDS[r.reason] ?? "Opted out"}`}</span>
              </li>
            ))}
          </ul>
          {dnc.length > 0 ? (
            <>
              <h3 id="supp-dnc-h">This workspace only</h3>
              <ul aria-labelledby="supp-dnc-h">
                {dnc.map((r) => (
                  <li key={r.key} className="wrap">
                    {label(r)}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      )}
    </section>
  );
}
