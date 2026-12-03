/**
 * The one polite live region (UI-44, UI-77). Outcomes ("Undone", "Sending paused") are
 * announced here; the region is always present so a screen reader hears each change.
 */
export function StatusLine({ message }: { message: string }) {
  return (
    <p className="status-line" role="status" aria-live="polite">
      {message}
    </p>
  );
}
