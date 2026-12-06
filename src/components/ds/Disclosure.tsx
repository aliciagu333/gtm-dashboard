"use client";

/**
 * A disclosure that expands in place (F-X-13, UI-48): "Show sequence" / "All 10 criteria".
 * Never a tooltip. The trigger carries aria-expanded and aria-controls; the panel has the
 * matching id and scrolls inside itself so long content never breaks the layout at 320 px.
 */
import { useState, type ReactNode } from "react";

export function Disclosure({
  id,
  label,
  contract,
  children,
  defaultOpen = false,
}: {
  id: string;
  label: string;
  contract: string;
  children?: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="disclosure-wrap">
      <button
        type="button"
        className="disclosure"
        data-contract={contract}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
      >
        {label}
      </button>
      <div id={id} className="disclosure-panel wrap" hidden={!open}>
        {children}
      </div>
    </div>
  );
}
