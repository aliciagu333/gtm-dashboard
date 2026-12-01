"use client";

import { useEffect, useMemo } from "react";
import { toSafeError } from "@/lib/errors";

/**
 * Route error boundary (SEC-44). Shows a generic message and a correlation id
 * only; the raw error is logged to the person's own browser console and never
 * rendered. No stack trace, file path, SQL or secret can reach the screen.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const safe = useMemo(() => toSafeError(error), [error]);
  useEffect(() => {
    // Detail stays local to this browser; it is never serialized or sent.
    console.error(safe.id, error);
  }, [error, safe.id]);
  return (
    <main>
      <h1>Something went wrong</h1>
      <p>{safe.message}</p>
      <p>Reference: {safe.id}</p>
      <button type="button" onClick={() => reset()}>
        Try again
      </button>
    </main>
  );
}
