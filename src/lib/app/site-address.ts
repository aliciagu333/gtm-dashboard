/**
 * Site-address guard (DB-115, ARCHITECTURE_V2_INTEGRITY §1.3). Browser data belongs to
 * one exact address. On the production site, opening from a different address shows the
 * guided "we moved" screen (restore from Drive) instead of an empty workspace.
 */
function normalize(origin: string): string {
  return origin.trim().replace(/\/+$/, "").toLowerCase();
}

export function addressMatches(current: string, permanent: string): boolean {
  return normalize(current) === normalize(permanent);
}

export interface MoveState {
  moved: boolean;
  permanent: string;
  message: string;
}

export function moveState(current: string, permanent: string): MoveState {
  const moved = !addressMatches(current, permanent);
  return {
    moved,
    permanent,
    message: moved
      ? `We moved. Your work is safe in your Google Drive. Open the app at ${permanent} and restore your backup to continue.`
      : "",
  };
}
