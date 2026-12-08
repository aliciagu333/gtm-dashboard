"use client";

/**
 * The reply card (SCREENS_SPEC §3a, F-S5-13). Their full message in the plain-text renderer
 * (React text only, never HTML or markdown: SEC-10), names direction-isolated (UI-93), "We think
 * they mean", a one-line decision and the full draft; Approve reply / Edit / Don't reply. Every
 * control is the Owner's (D118). The editor never approves: Enter makes a new line, Ctrl or Cmd +
 * Enter saves, and never while an IME is composing (UI-40).
 */
import { useEffect, useRef, useState } from "react";
import { NameText } from "@/components/ds/NameText";
import { shouldSubmitOnEnter } from "@/lib/ui/ime";
import { replyAgeLabel as ageLabel, INTENT_WORDS, type ReplyCardData, type ThreadItem } from "@/lib/replies/cards";
import { REPLY_INTENT, type ReplyIntent } from "@/lib/contracts/enums";

export interface ReplyCardHandlers {
  onApprove?: () => void;
  onSaveDraft?: (body: string) => Promise<boolean>;
  onDont?: () => void;
  onChangeIntent?: (intent: ReplyIntent) => void;
  onShowThread?: () => Promise<ThreadItem[]>;
}

export function ReplyCard({
  card,
  nowMs,
  handlers = {},
  busy = false,
  message = null,
}: {
  card: ReplyCardData;
  nowMs: number;
  handlers?: ReplyCardHandlers;
  busy?: boolean;
  message?: string | null;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(card.draft);
  const [saved, setSaved] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [thread, setThread] = useState<ThreadItem[] | null>(null);
  const lastCompositionEnd = useRef<number | null>(null);
  const id = `reply-${card.replyId}`;
  // A regenerated or re-shown draft replaces the editor text unless the Owner is typing.
  useEffect(() => {
    if (!editing) setText(card.draft);
  }, [card.draft, editing]);

  const save = async () => {
    if (!handlers.onSaveDraft || text === card.draft || !text.trim()) return;
    setSaved("Saving…");
    setSaved((await handlers.onSaveDraft(text)) ? "Saved" : "Not saved. Try again.");
  };

  return (
    <article className="reply-card" aria-labelledby={`${id}-who`}>
      <p id={`${id}-who`} className="reply-who wrap">
        <NameText text={card.person} />
        {card.company ? (
          <>
            , <NameText text={card.company} />
          </>
        ) : null}{" "}
        · {ageLabel(card.receivedAt, nowMs)}
      </p>
      <p className="reply-message wrap">{card.message}</p>

      <div className="reply-meaning">
        <span>We think they mean: {card.intentLabel}</span>{" "}
        <button
          type="button"
          className="btn btn-quiet"
          data-contract="REPLY.intent.change"
          aria-expanded={picking}
          aria-controls={`${id}-intents`}
          disabled={busy || !handlers.onChangeIntent}
          onClick={() => setPicking((v) => !v)}
        >
          Change
        </button>
        {picking ? (
          <ul id={`${id}-intents`} role="listbox" aria-label="What they mean" className="reply-intents">
            {REPLY_INTENT.filter((i) => i !== card.intent).map((i) => (
              <li
                key={i}
                role="option"
                aria-selected={false}
                tabIndex={0}
                onClick={() => {
                  setPicking(false);
                  handlers.onChangeIntent?.(i);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setPicking(false);
                    handlers.onChangeIntent?.(i);
                  }
                }}
              >
                {INTENT_WORDS[i]}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <p className="reply-decision wrap">
        <strong>Decision:</strong> {card.decision}
      </p>

      {card.held && card.reviewNotes?.length ? (
        <p className="reply-held wrap" role="note">
          Check this draft before approving: {card.reviewNotes.join("; ")}
        </p>
      ) : null}

      {editing ? (
        <label className="reply-editor">
          <span className="sr-only">Edit the draft</span>
          <textarea
            aria-label="Edit the draft"
            value={text}
            rows={8}
            onChange={(e) => {
              setText(e.target.value);
              setSaved(null);
            }}
            onBlur={() => void save()}
            onCompositionEnd={(e) => {
              lastCompositionEnd.current = e.timeStamp;
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
              const n = e.nativeEvent;
              if (shouldSubmitOnEnter({ key: e.key, isComposing: n.isComposing, keyCode: n.keyCode, timeStamp: e.timeStamp }, { lastCompositionEnd: lastCompositionEnd.current })) {
                e.preventDefault();
                void save();
              }
            }}
          />
        </label>
      ) : card.draft ? (
        <div className="reply-draft wrap" data-testid="reply-draft">
          {card.draft}
        </div>
      ) : (
        <p className="reply-nodraft wrap">{card.noDraftReason ?? "No suggestion for this one."}</p>
      )}
      {saved ? (
        <p className="reply-saved" aria-live="polite">
          {saved}
        </p>
      ) : null}

      {message ? (
        <p className="reply-result wrap" role="alert">
          {message}
        </p>
      ) : null}

      <div className="reply-actions">
        <button
          type="button"
          className="btn btn-primary"
          data-contract="REPLY.approve"
          disabled={busy || !card.draft || !handlers.onApprove || editing}
          onClick={() => handlers.onApprove?.()}
        >
          Approve reply
        </button>
        <button
          type="button"
          className="btn"
          data-contract="REPLY.edit"
          aria-expanded={editing}
          disabled={busy || !handlers.onSaveDraft}
          onClick={() => {
            if (editing) void save();
            setEditing((v) => !v);
          }}
        >
          {editing ? "Done editing" : card.draft ? "Edit" : "Write a reply"}
        </button>
        <button type="button" className="btn" data-contract="REPLY.dont" disabled={busy || !handlers.onDont} onClick={() => handlers.onDont?.()}>
          Don&rsquo;t reply
        </button>
        <button
          type="button"
          className="btn btn-quiet"
          data-contract="REPLY.thread"
          aria-expanded={thread !== null}
          disabled={!handlers.onShowThread}
          onClick={async () => {
            if (thread) setThread(null);
            else setThread((await handlers.onShowThread?.()) ?? []);
          }}
        >
          {thread ? "Hide the thread" : "Show the thread"}
        </button>
      </div>

      {thread ? (
        <ol className="reply-thread" aria-label="Earlier messages in this thread">
          {thread.map((t, i) => (
            <li key={i}>
              <p className="reply-thread-who">
                {t.ours ? "You" : <NameText text={t.from} />}
              </p>
              <p className="wrap">{t.body}</p>
            </li>
          ))}
        </ol>
      ) : null}
    </article>
  );
}
