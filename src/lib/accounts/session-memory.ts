/**
 * Accounts (BP-05b): what the list remembers for the current tab only, in sessionStorage.
 * Called from effects and event handlers, never during render (UI-36). Storage can be blocked
 * (private modes, policies): every call then does nothing and the screen reads the database.
 */

function store(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

function get(key: string): string | null {
  try {
    return store()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function set(key: string, value: string): void {
  try {
    store()?.setItem(key, value);
  } catch {
    /* blocked or full: nothing to remember */
  }
}

const nameKey = (accountId: string) => `gtm-account-name:${accountId}`;
const scrollKey = (url: string) => `gtm-scroll:${url}`;

/** The account page shows this name at once, before storage opens (it re-reads it). */
export function rememberAccountName(accountId: string, name: string): void {
  set(nameKey(accountId), name);
}

export function recallAccountName(accountId: string): string | null {
  return get(nameKey(accountId));
}

/** Back restores the list's scroll for this exact URL (path + query) (UI-55). */
export function rememberListScroll(url: string, y: number): void {
  set(scrollKey(url), String(y));
}

export function recallListScroll(url: string): number | null {
  const n = Number(get(scrollKey(url)) ?? "");
  return Number.isFinite(n) && n > 0 ? n : null;
}
