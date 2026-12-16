"use client";
/**
 * BP-30 screens (D630-D632): Settings -> Data sources (ENRICH.key; "No data vendors are connected
 * yet" and the CSV import while no vendor is cleared), Settings -> Meetings (REC.setting, off by
 * default), the Accounts "Enrich" button (ENRICH.run: estimate first, then Start), and the meeting
 * tools BP-17's meeting page mounts: consent (REC.consent), upload (REC.upload) and practice
 * (REHEARSE.start). Every change goes through the BP-30 actions (action wrapper).
 */
import { useEffect, useState, type FormEvent } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { saveVendorKey, hasVendorKey, NO_VENDORS_MESSAGE, type EnrichDeps } from "@/lib/enrich/actions";
import { setRecordingEnabled, recordingEnabled, confirmConsent, consentFor, uploadRecording, type MeetingAgents } from "@/lib/meetings/recording";
import type { PrivateFiles } from "@/lib/meetings/private-files";
import { startRehearsal, rehearsalTurn, finishRehearsal } from "@/lib/meetings/rehearsal";

export function DataSourcesPanel({ db, ctx, deps }: { db: Db; ctx: ActionContext; deps: EnrichDeps }) {
  const [connected, setConnected] = useState<Record<string, boolean>>({});
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void (async () => {
      const c: Record<string, boolean> = {};
      for (const v of deps.vendors) c[v.id] = await hasVendorKey(deps, v.id);
      setConnected(c);
    })();
  }, [deps]);
  const onSave = async (e: FormEvent, vendorId: string) => {
    e.preventDefault();
    setError(null);
    setStatus(null);
    const r = await saveVendorKey(db, ctx, { vendorId, key: keys[vendorId] ?? "" }, deps);
    if (!r.ok) return setError(r.message ?? "The key wasn't saved.");
    setKeys((k) => ({ ...k, [vendorId]: "" }));
    setConnected((c) => ({ ...c, [vendorId]: true }));
    setStatus("Key saved on this device. It is never backed up.");
  };
  return (
    <section aria-labelledby="data-sources-h">
      <h2 id="data-sources-h">Data sources</h2>
      {deps.vendors.length === 0 ? <p className="wrap">{NO_VENDORS_MESSAGE}</p> : null}
      {deps.vendors.map((v) => (
        <form key={v.id} data-contract="ENRICH.key" onSubmit={(e) => void onSave(e, v.id)} className="field">
          <h3 className="wrap">{v.name}</h3>
          <p className="wrap">{connected[v.id] ? "Connected with your key." : "No key saved yet."} Runs only when you press Enrich, with your own key and plan.</p>
          <label htmlFor={`vendor-key-${v.id}`}>Your {v.name} key</label>
          <input id={`vendor-key-${v.id}`} type="password" autoComplete="off" value={keys[v.id] ?? ""} onChange={(e) => setKeys((k) => ({ ...k, [v.id]: e.target.value }))} />
          <button type="submit" className="btn">
            Save key
          </button>
        </form>
      ))}
      <p className="wrap">
        You can always add your own data: <a href="/accounts?tab=import">Import a CSV file</a>
      </p>
      {error ? (
        <p role="alert" className="field-error wrap">
          {error}
        </p>
      ) : null}
      {status ? <p role="status">{status}</p> : null}
    </section>
  );
}

export function RecordingSettingPanel({ db, ctx }: { db: Db; ctx: ActionContext }) {
  const [on, setOn] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void recordingEnabled(db, ctx.ws).then(setOn);
  }, [db, ctx.ws]);
  const toggle = async () => {
    setError(null);
    const r = await setRecordingEnabled(db, ctx, { on: !on });
    if (!r.ok) return setError(r.message);
    setOn(!on);
    setStatus(!on ? "Recording is on. Each call still needs everyone's consent." : "Recording is off.");
  };
  return (
    <section aria-labelledby="rec-h" data-contract="REC.setting">
      <h2 id="rec-h">Call recordings</h2>
      <p className="wrap">Off by default. The app never joins a call. You add a transcript or a recording after the call, once everyone agreed.</p>
      <button type="button" role="switch" aria-checked={on} className="notif-switch" onClick={() => void toggle()}>
        Allow call recordings and transcripts
      </button>
      {error ? (
        <p role="alert" className="field-error wrap">
          {error}
        </p>
      ) : null}
      {status ? <p role="status">{status}</p> : null}
    </section>
  );
}

/** Consent, upload and practice for one meeting (BP-17's meeting page mounts this). */
export function MeetingTools({
  db,
  ctx,
  meetingId,
  files,
  storageOk,
  agents,
  nowMs,
  hasKit = true,
}: {
  db: Db;
  ctx: ActionContext;
  meetingId: string;
  files: PrivateFiles | null;
  storageOk: boolean;
  agents: MeetingAgents;
  nowMs: () => number;
  /** Practice is built from the meeting's kit, so it shows once the kit exists. */
  hasKit?: boolean;
}) {
  const [enabled, setEnabled] = useState(false);
  const [consented, setConsented] = useState(false);
  const [consentSaving, setConsentSaving] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [session, setSession] = useState<{ id: string; notice?: string } | null>(null);
  const [turns, setTurns] = useState<{ who: "You" | "Buyer"; text: string }[]>([]);
  const [reply, setReply] = useState("");
  useEffect(() => {
    void (async () => {
      setEnabled(await recordingEnabled(db, ctx.ws));
      setConsented(!!(await consentFor(db, ctx.ws, meetingId)));
    })();
  }, [db, ctx.ws, meetingId]);
  const onConsent = async (checked: boolean) => {
    if (!checked) return;
    // The box shows ticked at once; it unticks again if the consent was not saved.
    setConsented(true);
    setConsentSaving(true);
    const r = await confirmConsent(db, ctx, { meetingId, scriptVersion: 1, nowMs: nowMs() });
    setConsentSaving(false);
    if (!r.ok) {
      setConsented(false);
      setStatus(r.message);
    }
  };
  const onUpload = async (estimateSeen = true) => {
    if (!files) return;
    if (!file) return setStatus("Choose a transcript or a recording first.");
    // D225: one upload at a time; the status below appears only once the row is committed.
    setUploading(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const r = await uploadRecording(db, ctx, { meetingId, file: { name: file.name, type: file.type, bytes }, estimateSeen, nowMs: nowMs() }, { files, storage: { status: storageOk ? "ok" : "low" }, agents });
      setStatus(r.ok ? (r.notice ?? "Transcript read. Check the outcome fields it filled.") : (r.message ?? "That file wasn't added."));
    } catch {
      setStatus("That file wasn't added. Try again.");
    } finally {
      setUploading(false);
    }
  };
  const onPractice = async () => {
    const r = await startRehearsal(db, ctx, { meetingId, nowMs: nowMs() }, { agents });
    if (!r.ok) return setStatus(r.message ?? "Practice didn't start.");
    setSession({ id: r.sessionId, notice: r.notice });
    setTurns([]);
  };
  const onSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return;
    const text = reply;
    const r = await rehearsalTurn(db, ctx, { sessionId: session.id, text, nowMs: nowMs() }, { agents });
    if (!r.ok) return setStatus(r.message ?? "That turn didn't go through.");
    setReply("");
    setTurns((t) => [...t, { who: "You", text }, { who: "Buyer", text: r.reply ?? "" }]);
  };
  const onFinish = async () => {
    if (!session) return;
    const fb = await finishRehearsal(db, ctx, { sessionId: session.id, nowMs: nowMs() }, { agents });
    setStatus(fb.points.length ? fb.points.map((p) => p.text).join(" · ") : (fb.message ?? "No feedback to give yet"));
    setSession(null);
  };
  if (!enabled && !hasKit && !status) return null;
  return (
    <section aria-labelledby={`tools-${meetingId}`}>
      <h3 id={`tools-${meetingId}`}>Recording and practice</h3>
      {enabled ? (
        <>
          <div data-contract="REC.consent">
            <label>
              <input type="checkbox" checked={consented} disabled={consented} onChange={(e) => void onConsent(e.target.checked)} />
              Everyone on this call agreed to recording
            </label>
          </div>
          <label>
            Transcript or recording
            <input type="file" accept=".txt,.vtt,.srt,.md,audio/*,video/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <p className="wrap">Audio and video stay on this device and are not turned into text, because that needs a paid service.</p>
          <button type="button" className="btn" data-contract="REC.upload" disabled={!consented || consentSaving || uploading || !files} onClick={() => void onUpload()}>
            Add to this meeting
          </button>
        </>
      ) : null}
      {hasKit ? (
        <button type="button" className="btn" data-contract="REHEARSE.start" onClick={() => void onPractice()}>
          Practise this meeting
        </button>
      ) : null}
      {session ? (
        <div>
          {session.notice ? <p className="wrap">{session.notice}</p> : null}
          <ul className="plain-list">
            {turns.map((t, i) => (
              <li key={i} className="wrap">
                {t.who}: {t.text}
              </li>
            ))}
          </ul>
          <form onSubmit={(e) => void onSend(e)}>
            <label htmlFor={`reply-${meetingId}`}>Your reply</label>
            <textarea id={`reply-${meetingId}`} maxLength={4000} value={reply} onChange={(e) => setReply(e.target.value)} />
            <button type="submit" className="btn">
              Send
            </button>{" "}
            <button type="button" className="btn" onClick={() => void onFinish()}>
              Finish and see feedback
            </button>
          </form>
        </div>
      ) : null}
      {status ? <p role="status" className="wrap">{status}</p> : null}
    </section>
  );
}
