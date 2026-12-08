/**
 * In-flight screen actions (BP-12b). A button that changes the database registers its work here
 * the moment it is pressed, so the e2e read-only database hook (cost-view.ts exposeTestDb) can
 * read after the action has finished instead of racing it. No effect on the product: nothing
 * else waits on it, and the hook it serves exists only under Playwright.
 */
const pending = new Set<Promise<unknown>>();

/** Register `work` (already started) until it settles; returns it unchanged. */
export function trackUiAction<T>(work: Promise<T>): Promise<T> {
  pending.add(work);
  const done = () => pending.delete(work);
  work.then(done, done);
  return work;
}

/** Resolves once every registered action has settled (including ones started meanwhile). */
export async function uiActionsIdle(): Promise<void> {
  while (pending.size) await Promise.allSettled([...pending]);
}
