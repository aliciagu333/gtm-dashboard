/**
 * Empty state (F-X-05). An empty list shows a status, a teaching line in place, and exactly
 * one action — never a dead end. The action is a plain link so it works before hydration.
 */
export function EmptyState({
  status,
  teach,
  action,
}: {
  status: string;
  teach: string;
  action: { contract: string; label: string; href: string };
}) {
  return (
    <div className="empty card" role="group" aria-label={status}>
      <p className="empty-status">{status}</p>
      <p className="empty-teach wrap">{teach}</p>
      <a className="btn" href={action.href} data-contract={action.contract}>
        {action.label}
      </a>
    </div>
  );
}
