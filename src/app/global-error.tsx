"use client";

import { useEffect, useMemo } from "react";
import { toSafeError } from "@/lib/errors";

/**
 * Last-resort error boundary (SEC-44). Same rule as error.tsx: generic message
 * plus correlation id, never the raw error.
 */
export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
}) {
  const safe = useMemo(() => toSafeError(error), [error]);
  useEffect(() => {
    console.error(safe.id, error);
  }, [error, safe.id]);
  return (
    <html lang="en">
      <body>
        <main>
          <h1>Something went wrong</h1>
          <p>{safe.message}</p>
          <p>Reference: {safe.id}</p>
        </main>
      </body>
    </html>
  );
}
