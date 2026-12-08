"use client";

/**
 * Settings → "Sort replies with AI" (REPLY.ai.toggle, F-S5-01). Off by default. Turning it on
 * first shows the data notice (reply text goes to Claude with the founder's own key); only
 * "Turn on" in the notice switches it on. Off: no reply text goes to any model and every reply
 * lands in Needs you; opt-out words are still handled by code either way.
 */
import { useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";

export function AiSortingSetting({ db, ws }: { db: Db; ws: string }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [asking, setAsking] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const ctx = { role: "owner" as const, ws, actorId: null };

  useEffect(() => {
    let live = true;
    void (async () => {
      const [{ aiSortingOn }, { AI_NOTICE }] = await Promise.all([import("@/lib/replies/store"), import("@/lib/replies/actions")]);
      const v = await aiSortingOn(db);
      if (live) {
        setOn(v);
        setNotice(AI_NOTICE);
      }
    })();
    return () => {
      live = false;
    };
  }, [db]);

  const set = async (value: boolean) => {
    const { setAiSorting } = await import("@/lib/replies/actions");
    const r = await setAiSorting(db, ctx, { on: value, noticeSeen: value });
    if (r.ok) {
      setOn(value);
      setMsg(value ? "Replies will be sorted with AI from the next check." : "Replies are no longer sent to AI.");
    } else setMsg(r.message);
    setAsking(false);
  };

  return (
    <section aria-labelledby="reply-ai-h" data-contract="REPLY.ai.toggle">
      <h2 id="reply-ai-h">Replies</h2>
      <label className="switch-row">
        <button
          type="button"
          role="switch"
          className="btn"
          aria-checked={on === true}
          aria-label="Sort replies with AI"
          disabled={on === null}
          onClick={() => (on ? void set(false) : setAsking(true))}
        >
          {on ? "On" : "Off"}
        </button>{" "}
        Sort replies with AI
      </label>
      {asking ? (
        <div role="dialog" aria-modal="false" aria-labelledby="reply-ai-notice-h" className="reply-notice">
          <h3 id="reply-ai-notice-h">Before you turn this on</h3>
          <p className="wrap">{notice}</p>
          <button type="button" className="btn btn-primary" data-contract="REPLY.ai.toggle" onClick={() => void set(true)}>
            Turn on
          </button>{" "}
          <button type="button" className="btn" data-contract="REPLY.ai.toggle" onClick={() => setAsking(false)}>
            Not now
          </button>
        </div>
      ) : null}
      {msg ? <p className="wrap">{msg}</p> : null}
    </section>
  );
}
