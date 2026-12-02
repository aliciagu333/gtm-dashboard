"use client";

/**
 * Developer-only diagnostics page (BP-01a scope). Hidden in a production build: it renders
 * nothing useful when NODE_ENV is "production". It shows storage health now; leader tab,
 * schema version and the integrity result are wired to the live database in BP-01b/BP-02.
 */
import { useEffect, useState } from "react";
import { isDiagnosticsEnabled } from "@/lib/db/diagnostics";

interface StorageView {
  persisted: boolean;
  usage: number;
  quota: number;
}

export default function DiagnosticsPage() {
  const enabled = isDiagnosticsEnabled(process.env.NODE_ENV);
  const [storage, setStorage] = useState<StorageView | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const read = async () => {
      if (typeof navigator === "undefined" || !navigator.storage) return;
      const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
      const est = navigator.storage.estimate ? await navigator.storage.estimate() : {};
      if (!cancelled) {
        setStorage({ persisted, usage: est.usage ?? 0, quota: est.quota ?? 0 });
      }
    };
    void read();
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  if (!enabled) {
    return (
      <main>
        <h1>Diagnostics</h1>
        <p>Not available in production.</p>
      </main>
    );
  }

  return (
    <main>
      <h1>Diagnostics (developer)</h1>
      <section>
        <h2>Storage</h2>
        {storage ? (
          <ul>
            <li>Persistent storage granted: {String(storage.persisted)}</li>
            <li>Used: {storage.usage} bytes</li>
            <li>Quota: {storage.quota} bytes</li>
          </ul>
        ) : (
          <p>Reading storage status…</p>
        )}
      </section>
      <section>
        <h2>Database</h2>
        <p>Leader tab, schema version and integrity are shown once the app shell wires the database (BP-01b/BP-02).</p>
      </section>
    </main>
  );
}
