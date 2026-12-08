"use client";

/**
 * Settings → Voice (BP-07, F-S3-01): paste 3–5 sent emails (paste only; pasted HTML becomes
 * plain text, UI-63), build the voice (one short line in words), and move three tone dials (each
 * move is a new profile version). The voice check on drafts shows "not yet checked" until the
 * live E2 eval is logged (it can only add a hold). Ctrl/Cmd+Enter adds an email, never during
 * IME composition (UI-40).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { E2EConfig } from "@/lib/app/fakes-bridge";
import type { VoiceDials, VoiceProfile, VoiceSample } from "@/lib/voice/profile";
import { shouldSubmitOnEnter } from "@/lib/ui/ime";
import { PlainText } from "@/lib/ui/plain-text";
import { Button } from "../ds/Button";
import { StatusLine } from "../ds/StatusLine";

const SENDER = "owner";
const DIALS: { key: keyof VoiceDials; label: string; low: string; high: string }[] = [
  { key: "formality", label: "Formality", low: "casual", high: "formal" },
  { key: "length", label: "Length", low: "shorter", high: "longer" },
  { key: "warmth", label: "Warmth", low: "neutral", high: "warm" },
];
const DEFAULT_DIALS: VoiceDials = { formality: 3, length: 3, warmth: 3 };

export function VoicePanel({ ready, getDb, getWs, getE2E = () => null }: { ready: boolean; getDb: () => Db | null; getWs: () => string | null; getE2E?: () => E2EConfig | null }) {
  const [samples, setSamples] = useState<VoiceSample[]>([]);
  const [profile, setProfile] = useState<VoiceProfile | null>(null);
  const [text, setText] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lastCompositionEnd = useRef<number | null>(null);

  const load = useCallback(async () => {
    const db = getDb();
    const ws = getWs();
    if (!db || !ws) return;
    const m = await import("@/lib/voice/profile");
    setSamples(await m.listVoiceSamples(db, ws, SENDER));
    setProfile(await m.getVoiceProfile(db, ws, SENDER));
  }, [getDb, getWs]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  const withDb = async (fn: (db: Db, ws: string) => Promise<void>) => {
    const db = getDb();
    const ws = getWs();
    if (!db || !ws) return;
    setBusy(true);
    try {
      await fn(db, ws);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const add = () =>
    withDb(async (db, ws) => {
      const { addVoiceSample } = await import("@/lib/voice/profile");
      const r = await addVoiceSample(db, { role: "owner", ws, actorId: null }, { sender: SENDER, text });
      if (r.ok) setText("");
      setStatus(r.ok ? "Email added." : r.message);
    });

  const build = () =>
    withDb(async (db, ws) => {
      const [{ buildVoice }, { browserAgentCall }] = await Promise.all([import("@/lib/voice/profile"), import("../drafts/agent-call")]);
      const call = await browserAgentCall(db, ws, {
        e2e: !!getE2E(),
        getKey: async () => {
          const { KeyStore, idbBackend } = await import("@/lib/ai/keystore");
          return new KeyStore({ backend: idbBackend() }).get();
        },
      });
      const r = await buildVoice(db, { role: "owner", ws, actorId: null }, { sender: SENDER, call: call as never });
      setStatus(r.ok ? "Your voice is ready." : r.message);
    });

  const dial = (key: keyof VoiceDials, value: number) =>
    withDb(async (db, ws) => {
      const { setDials } = await import("@/lib/voice/profile");
      const cur = { ...DEFAULT_DIALS, ...(profile?.dials ?? {}) } as VoiceDials;
      const r = await setDials(db, { role: "owner", ws, actorId: null }, { sender: SENDER, dials: { ...cur, [key]: value } });
      setStatus(r.ok ? null : r.message);
    });

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    // UI-63: keep only the plain text of a paste (never the HTML).
    const plain = e.clipboardData.getData("text/plain");
    if (e.clipboardData.getData("text/html")) {
      e.preventDefault();
      setText((t) => t + plain);
    }
  };

  const canBuild = samples.length >= 3 && samples.length <= 5;
  const dials = { ...DEFAULT_DIALS, ...(profile?.dials ?? {}) } as VoiceDials;
  return (
    <section aria-labelledby="voice-title" className="card">
      <h2 id="voice-title">Voice</h2>
      <p className="muted wrap">Paste 3–5 emails you sent. Drafts are written to sound like them. Nothing is read from your mailbox.</p>
      <div className="setup-field">
        <label htmlFor="voice-sample">Add a sent email</label>
        <textarea
          id="voice-sample"
          rows={6}
          value={text}
          disabled={!ready || samples.length >= 5}
          onChange={(e) => setText(e.target.value)}
          onPaste={onPaste}
          onCompositionEnd={(e) => (lastCompositionEnd.current = e.timeStamp)}
          onKeyDown={(e) => {
            if (!(e.ctrlKey || e.metaKey)) return;
            const ne = e.nativeEvent;
            if (shouldSubmitOnEnter({ key: e.key, isComposing: ne.isComposing, keyCode: ne.keyCode, timeStamp: e.timeStamp }, { lastCompositionEnd: lastCompositionEnd.current })) {
              e.preventDefault();
              if (text.trim()) void add();
            }
          }}
        />
      </div>
      <p>
        <Button contract="VOICE.paste" onClick={() => void add()} disabled={busy || !ready || !text.trim() || samples.length >= 5}>
          Add email
        </Button>
      </p>
      <ul className="plain-list" aria-label="Sent emails">
        {samples.map((s) => (
          <li key={s.id} className="wrap">
            <PlainText>{s.firstLine}</PlainText>
          </li>
        ))}
      </ul>
      {!canBuild ? <p className="muted">You have {samples.length}. Add 3–5 for a good match.</p> : null}
      <Button contract="VOICE.build" onClick={() => void build()} disabled={busy || !ready || !canBuild}>
        Build my voice
      </Button>
      {profile ? (
        <>
          <p className="wrap" data-testid="voice-preview">
            <PlainText>{profile.summary}</PlainText>
          </p>
          <p className="muted">Voice check on drafts: not yet checked</p>
          <div data-contract="VOICE.dials" className="stack">
            {DIALS.map((d) => (
              <div key={d.key} className="setup-field">
                <label htmlFor={`dial-${d.key}`}>
                  {d.label} ({d.low} to {d.high}): {dials[d.key]}
                </label>
                <input
                  id={`dial-${d.key}`}
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={dials[d.key]}
                  disabled={busy}
                  onChange={(e) => void dial(d.key, Number(e.target.value))}
                />
              </div>
            ))}
          </div>
        </>
      ) : null}
      {status ? <StatusLine message={status} /> : null}
    </section>
  );
}
