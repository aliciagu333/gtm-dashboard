/**
 * The copied email on Today's manual path (contract row MANUAL.copy, F-S4-01, UI-57). After
 * "Copy email" it says "Copied" and offers "Open your email app"; when the browser blocks the
 * clipboard it says "Copy failed, select and copy". Either way the whole email (subject, body
 * and footer with the opt-out line) stays on screen as ordinary selectable text, and the
 * outcome is announced in a polite live region, so copying never fails silently.
 */
export type CopyState = "copied" | "copy_failed";

export function CopyEmailPanel({ subject, text, state, to }: { subject: string; text: string; state: CopyState; to?: string | null }) {
  const mailto = `mailto:${to ? encodeURIComponent(to) : ""}?subject=${encodeURIComponent(subject)}`;
  return (
    <div className="manual-copy">
      <p className="manual-copy-status wrap" role="status" aria-live="polite">
        {state === "copied" ? "Copied. Paste it into a new email." : "Copy failed, select and copy"}
      </p>
      {state === "copied" ? (
        <p className="wrap">
          <a href={mailto}>Open your email app</a>
        </p>
      ) : null}
      <dl className="manual-copy-text">
        <dt>Subject</dt>
        <dd className="wrap">{subject}</dd>
        <dt>Email</dt>
        <dd className="manual-copy-body wrap">{text}</dd>
      </dl>
    </div>
  );
}
