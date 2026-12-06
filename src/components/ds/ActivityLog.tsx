/**
 * Activity log (F-X-04, interaction_contract CMP.activity.open). The caller's visible actions,
 * newest first, in plain words. An empty log shows a plain empty line, not a dead panel.
 */
import type { ActivityEntry } from "@/lib/ui/undo";

function phrase(e: ActivityEntry): string {
  if (e.action === "undo") return "Undone";
  if (e.action === "mark_read") return "Marked as read";
  return e.action.replace(/_/g, " ");
}

export function ActivityLog({ entries }: { entries: ActivityEntry[] }) {
  return (
    <section className="activity" role="region" aria-labelledby="activity-heading">
      <h2 id="activity-heading">Activity</h2>
      {entries.length === 0 ? (
        <p className="activity-empty">No activity yet.</p>
      ) : (
        <ul className="activity-list">
          {entries.map((e) => (
            <li key={e.seq} className="activity-item wrap">
              {phrase(e)}
              {e.subject ? <span className="label activity-subject"> {e.subject}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
