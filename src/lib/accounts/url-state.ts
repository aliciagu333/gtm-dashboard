/**
 * Accounts list state in the URL search params (UI-55): Back / Forward restore the tab, sort
 * and filters. Defaults are omitted from the query; unknown keys and invalid or hostile values
 * are dropped (never thrown, never echoed).
 */
export const SORT_KEYS = [
  "rank",
  "company",
  "fit",
  "reason",
  "signal",
  "strength",
  "last_contacted",
  "owner",
  "stage_track",
] as const;
export type ListSort = (typeof SORT_KEYS)[number];

export const DIRS = ["asc", "desc"] as const;
export type ListDir = (typeof DIRS)[number];

export const OWNERS = ["you", "unassigned"] as const;
export type OwnerFilter = (typeof OWNERS)[number];

const TIER_VALUES = ["A", "B", "C", "D"] as const;
export type TierFilter = (typeof TIER_VALUES)[number];

export const STRENGTHS = ["Strong", "Some", "None"] as const;
export type StrengthFilter = (typeof STRENGTHS)[number];

export const LAST_CONTACTED = ["never", "last_30_days", "over_30_days"] as const;
export type LastFilter = (typeof LAST_CONTACTED)[number];

export type ListState = Readonly<{
  /** A segment id, "lessons", or null for the first tab. */
  tab: string | null;
  sort: ListSort;
  dir: ListDir;
  owner: OwnerFilter | null;
  tier: TierFilter | null;
  strength: StrengthFilter | null;
  last: LastFilter | null;
}>;

export const DEFAULT_LIST_STATE: ListState = Object.freeze({
  tab: null,
  sort: "rank",
  dir: "desc",
  owner: null,
  tier: null,
  strength: null,
  last: null,
});

const TAB = /^[A-Za-z0-9_-]{1,80}$/;

function pick<T extends string>(allowed: readonly T[], v: string | null): T | null {
  return v !== null && (allowed as readonly string[]).includes(v) ? (v as T) : null;
}

export function listStateToSearch(state: ListState): string {
  const p = new URLSearchParams();
  if (state.tab !== null && TAB.test(state.tab)) p.set("tab", state.tab);
  if (state.sort !== DEFAULT_LIST_STATE.sort) p.set("sort", state.sort);
  if (state.dir !== DEFAULT_LIST_STATE.dir) p.set("dir", state.dir);
  if (state.owner) p.set("owner", state.owner);
  if (state.tier) p.set("tier", state.tier);
  if (state.strength) p.set("strength", state.strength);
  if (state.last) p.set("last", state.last);
  const q = p.toString();
  return q ? `?${q}` : "";
}

export function listStateFromSearch(search: string): ListState {
  let p: URLSearchParams;
  try {
    p = new URLSearchParams(search);
  } catch {
    return DEFAULT_LIST_STATE;
  }
  const tab = p.get("tab");
  return {
    tab: tab !== null && TAB.test(tab) ? tab : null,
    sort: pick(SORT_KEYS, p.get("sort")) ?? DEFAULT_LIST_STATE.sort,
    dir: pick(DIRS, p.get("dir")) ?? DEFAULT_LIST_STATE.dir,
    owner: pick(OWNERS, p.get("owner")),
    tier: pick(TIER_VALUES, p.get("tier")),
    strength: pick(STRENGTHS, p.get("strength")),
    last: pick(LAST_CONTACTED, p.get("last")),
  };
}
