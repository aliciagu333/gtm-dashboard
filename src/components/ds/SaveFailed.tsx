"use client";
/**
 * The safety net for a save that failed in a way no screen caught (D276): an error from the
 * database that nobody handled used to leave the page looking as if the change was kept.
 */
import { useEffect, useState } from "react";
import { isLeaderChangedError, isQuotaExceededError } from "@/lib/db/client-errors";

/** An error the browser database raised: it carries Postgres' severity, or is one of ours. */
export function isStorageError(e: unknown): boolean {
  return isLeaderChangedError(e) || isQuotaExceededError(e) || (typeof e === "object" && e !== null && "severity" in e);
}

export function SaveFailed() {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const on = (e: PromiseRejectionEvent) => {
      if (isStorageError(e.reason)) setFailed(true);
    };
    window.addEventListener("unhandledrejection", on);
    return () => window.removeEventListener("unhandledrejection", on);
  }, []);
  if (!failed) return null;
  return (
    <div className="toast" role="alert">
      <span className="toast-message wrap">Your last change may not be saved. Reload the page, check it, and try again.</span>
      <button type="button" className="btn" onClick={() => window.location.reload()}>
        Reload
      </button>
    </div>
  );
}
