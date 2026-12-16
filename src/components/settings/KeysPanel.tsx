"use client";

/**
 * Settings -> Keyboard (BP-08, SETTINGS.keys, WCAG 2.1.4): turn the review shortcuts off, or
 * give an action another key. A key already used by another action is refused ("Already used
 * for …"). Saved in the Owner's user_settings.
 */
import { useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { ACTION_LABELS, DEFAULT_KEYS, type DeckAction, type KeyMap } from "@/lib/queue/keys";

const EDITABLE: DeckAction[] = ["approve", "edit", "skip", "later", "next", "prev"];

export function KeysPanel({ db, ctx }: { db: Db; ctx: ActionContext }) {
  const [enabled, setEnabled] = useState(true);
  const [keys, setKeys] = useState<KeyMap>(DEFAULT_KEYS);
  const [draft, setDraft] = useState<Partial<Record<DeckAction, string>>>({});
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    void import("@/lib/queue/key-settings").then(async ({ getKeySettings }) => {
      const s = await getKeySettings(db, ctx.ws);
      setEnabled(s.enabled);
      setKeys(s.keys);
    });
  }, [db, ctx.ws]);

  const save = async (nextEnabled: boolean, remap: Partial<Record<DeckAction, string>>): Promise<void> => {
    const { saveKeySettings } = await import("@/lib/queue/key-settings");
    const r = await saveKeySettings(db, ctx, { enabled: nextEnabled, remap });
    if (!r.ok) {
      setMsg(r.message);
      return;
    }
    setMsg("Saved");
    setEnabled(r.settings.enabled);
    setKeys(r.settings.keys);
    setDraft({});
  };

  return (
    <section aria-labelledby="keys-h" data-contract="SETTINGS.keys">
      <h2 id="keys-h">Keyboard</h2>
      <p className="wrap">Review shortcuts work only when the review list has focus, never while you type.</p>
      <button
        type="button"
        role="switch"
        className="btn"
        aria-checked={enabled}
        aria-label="Keyboard shortcuts"
        onClick={() => void save(!enabled, {})}
      >
        Keyboard shortcuts: {enabled ? "On" : "Off"}
      </button>
      <div className="stack">
        {EDITABLE.map((a) => (
          <label key={a} className="field">
            <span>{ACTION_LABELS[a]}</span>
            <input
              value={draft[a] ?? keys[a]}
              maxLength={1}
              autoComplete="off"
              onChange={(e) => {
                const v = e.target.value.toLowerCase();
                setDraft((d) => ({ ...d, [a]: v }));
                if (v.length === 1) void save(enabled, { [a]: v });
              }}
            />
          </label>
        ))}
      </div>
      {msg ? <p role="status">{msg}</p> : null}
    </section>
  );
}
