"use client";
/**
 * What the app found when it opened (BP-13b, D482): a restore from Drive, the post-restore hold,
 * a backup problem, Google pausing our sign-in client (SEC-48), or newer work here than in the
 * newest backup (a comparison, DB-110). Plain words only; nothing here sends or deletes anything.
 */
import { useState } from "react";

export interface LaunchNotesView {
  restored: string | null;
  hold: string | null;
  problem: string | null;
  paused: string | null;
  comparison: { localChanges: number; backupChanges: number; backupId: string; backupDevice: string } | null;
  alert: string | null;
}

export const HOLD_TEXT = "Checking for replies since your backup — sending resumes when done";

export function LaunchNotes({ view }: { view: LaunchNotesView | null }) {
  const [compareOpen, setCompareOpen] = useState(false);
  if (!view) return null;
  const { restored, hold, problem, paused, comparison, alert } = view;
  if (!restored && !hold && !problem && !paused && !comparison && !alert) return null;
  return (
    <div className="stack launch-notes">
      {paused ? (
        <p className="notice wrap" data-testid="google-paused">
          {paused}
        </p>
      ) : null}
      {restored ? <p className="notice wrap">{restored}</p> : null}
      {hold ? <p className="notice wrap">{hold}</p> : null}
      {problem ? (
        <p className="notice wrap" data-testid="backup-problem">
          {problem}
        </p>
      ) : null}
      {alert ? (
        <p className="notice wrap" role="alert">
          {alert}
        </p>
      ) : null}
      {comparison ? (
        <div className="stack">
          <p className="notice wrap">
            This device has newer work than your newest backup, so nothing was restored over it.
          </p>
          <button type="button" className="btn" data-contract="DATA.compare" onClick={() => setCompareOpen((v) => !v)}>
            Compare
          </button>
          {compareOpen ? (
            <p className="notice wrap">
              This device: {comparison.localChanges} changes. Newest backup (from {comparison.backupDevice}): {comparison.backupChanges} changes.
              Keep this device&rsquo;s work and back it up, or pick a version under Restore a version.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
