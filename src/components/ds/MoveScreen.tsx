/**
 * Guided "we moved" screen (DB-115). Browser data belongs to one exact address; opening from
 * a different one shows this guided move (restore from Drive) instead of an empty workspace.
 */
export function MoveScreen({ permanent }: { permanent: string }) {
  return (
    <main className="move">
      <h1>We moved</h1>
      <p className="wrap">
        Your work is safe in your Google Drive. This browser has no data for this address because
        the app moved.
      </p>
      <p className="wrap">
        Open the app at <strong>{permanent}</strong> and restore your latest backup to continue
        exactly where you left off.
      </p>
    </main>
  );
}
