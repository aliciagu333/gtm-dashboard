"use client";

/**
 * The ⓘ definition control (F-X-12, UI-46, UI-47). A hand-built CLICK/tap popover — not a
 * hover/focus tooltip (UI-47), so it never covers a control that regained focus. A real
 * <button> with an accessible name controls its own panel; the panel starts hidden, holds
 * ≤35 words, closes on Esc and returns focus to the button. Its text never repeats the
 * label. ≥24×24 px hit area (tokens.css .info).
 */
import { useRef, useState } from "react";

export function Info({
  id,
  label,
  text,
  contract = "CMP.info",
}: {
  id: string;
  label: string;
  text: string;
  contract?: string;
}) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);

  return (
    <span className="info-wrap">
      <button
        ref={btnRef}
        type="button"
        className="info"
        data-contract={contract}
        aria-label={label}
        aria-controls={id}
        aria-expanded={open}
        onClick={() => {
          // Keep the trigger focused on click so Esc (handled below) always closes the panel —
          // macOS WebKit/Safari does not focus a <button> on click, which otherwise strands the
          // keyboard-close path there (D149). Styling uses :focus-visible, so no ring flashes for
          // mouse users.
          setOpen((o) => !o);
          btnRef.current?.focus();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setOpen(false);
            btnRef.current?.focus();
          }
        }}
      >
        i
      </button>
      <span id={id} role="note" className="info-panel wrap" hidden={!open}>
        {text}
      </span>
    </span>
  );
}
