"use client";

/**
 * The one button (UI-35, UI-38, CC-11). Every button carries a data-contract. A critical
 * action may set `pendingUntilHydrated` so it renders disabled on the server and enables
 * only once the app has hydrated — a click before hydration can never be a silent no-op.
 */
import { useEffect, useState, type ReactNode } from "react";
import type React from "react";

export function Button({
  contract,
  children,
  onClick,
  primary,
  pendingUntilHydrated,
  ariaLabel,
  ariaExpanded,
  ariaControls,
  ariaDisabled,
  ariaDescribedBy,
  buttonRef,
  disabled: disabledProp,
  trustedOnly,
}: {
  contract: string;
  children?: ReactNode;
  onClick?: () => void;
  primary?: boolean;
  pendingUntilHydrated?: boolean;
  ariaLabel?: string;
  ariaExpanded?: boolean;
  ariaControls?: string;
  /** Focusable but inactive, with the reason linked by aria-describedby (BP-09 unusual items). */
  ariaDisabled?: boolean;
  ariaDescribedBy?: string;
  buttonRef?: React.Ref<HTMLButtonElement>;
  disabled?: boolean;
  /** Only a real press by the person acts; a script-dispatched click is ignored (BP-09 approvals, GC-A1). */
  trustedOnly?: boolean;
}) {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const disabled = disabledProp || (pendingUntilHydrated ? !hydrated : undefined) || undefined;
  return (
    <button
      type="button"
      className={primary ? "btn btn-primary" : "btn"}
      data-contract={contract}
      onClick={ariaDisabled || !onClick ? undefined : (e) => (trustedOnly && !e.isTrusted ? undefined : onClick())}
      disabled={disabled}
      aria-disabled={ariaDisabled ? "true" : undefined}
      aria-describedby={ariaDescribedBy}
      ref={buttonRef}
      aria-label={ariaLabel}
      aria-expanded={ariaExpanded}
      aria-controls={ariaControls}
    >
      {children}
    </button>
  );
}
