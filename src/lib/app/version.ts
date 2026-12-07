/**
 * Safe updates (ARCHITECTURE_V2_INTEGRITY §8, UI-94/UI-95). A new version never reloads
 * by itself and never runs new code against an old tab's data: an old tab that sees a
 * newer schema goes read-only and asks to reload; an update while editing waits for a click.
 */
export const NEW_VERSION_MESSAGE = "A new version is ready. Reload";
export const UPDATE_READY_MESSAGE = "Update ready — back up & reload";

/** How this tab's schema compares to one it just observed (another tab / the database). */
export function compareSchema(local: number, observed: number): "same" | "older" | "newer" {
  if (local === observed) return "same";
  return local < observed ? "older" : "newer";
}

/** An old tab that observes a newer schema must stop writing until it reloads. */
export function shouldGoReadOnly(localSchema: number, observedSchema: number): boolean {
  return observedSchema > localSchema;
}

/** The update banner never auto-reloads — not even when a worker is waiting or idle. */
export function updateBannerState(opts: { hasWaitingWorker: boolean; isEditing: boolean }): {
  show: boolean;
  autoReload: false;
} {
  return { show: opts.hasWaitingWorker, autoReload: false };
}

/**
 * Rollback while founders have the app open (BP-09b, UI-94 re-test). When the site serves a
 * build different from the one this tab runs, older (a rollback) or newer (a deploy), the tab
 * shows the update banner and never reloads by itself. An unreadable version file (`null`)
 * never breaks the open app: no banner.
 */
export function servedVersionBanner(o: { running: string; served: string | null }): {
  show: boolean;
  autoReload: false;
  message: string;
} {
  const show = typeof o.served === "string" && o.served.length > 0 && o.served !== o.running;
  return { show, autoReload: false, message: NEW_VERSION_MESSAGE };
}
