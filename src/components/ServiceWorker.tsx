"use client";

/**
 * Registers the versioned service worker (installable app; safe updates, ARCHITECTURE_V2
 * §8). Registration is best-effort and never blocks the UI. The worker itself never
 * auto-reloads an open tab (UI-95) — the new-version banner waits for the founder's click.
 */
import { useEffect } from "react";

export function ServiceWorker() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        /* offline-first is an enhancement; the app still works without it */
      });
    }
  }, []);
  return null;
}
