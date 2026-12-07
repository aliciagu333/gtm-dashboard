import { describe, expect, it } from "vitest";
import { listStateFromSearch, listStateToSearch, DEFAULT_LIST_STATE } from "@/lib/accounts/url-state";

// UI-55 (re-tested at BP-05b; home BP-08): Back / Forward must keep the Accounts tab, sort and
// filters. They live in the URL search params, so history restores them; scroll restoration
// is checked in the e2e (tests/e2e/bp-05b-accounts.spec.ts).
//
// API fixed here: listStateToSearch(state) -> "?tab=...&sort=..." (defaults omitted) and
// listStateFromSearch(search) -> state (unknown keys and values dropped, never thrown);
// state = { tab, sort, dir, owner, tier, strength, last }.
describe("UI-55 Accounts list state lives in the URL", () => {
  it("round-trips tab, sort and every filter", () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-55 "Filters and deck cursor in URL search params"
    const s = { ...DEFAULT_LIST_STATE, tab: "seg_1", sort: "last_contacted", dir: "asc", owner: "you", tier: "A", strength: "Strong", last: "last_30_days" } as const;
    expect(listStateFromSearch(listStateToSearch(s))).toEqual(s);
  });

  it("the default state is an empty query string, and an empty query is the default state", () => {
    // @spec: docs/design/SCREENS_SPEC.md §5 "The default sort is fit, highest first"
    expect(listStateToSearch(DEFAULT_LIST_STATE)).toBe("");
    expect(listStateFromSearch("")).toEqual(DEFAULT_LIST_STATE);
    expect(DEFAULT_LIST_STATE.sort).toBe("rank");
  });

  it("drops unknown or hostile values instead of throwing or echoing them", () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-55; docs/STANDARDS.md validate inputs at the boundary
    const s = listStateFromSearch("?sort=score&dir=sideways&tier=Z&strength=%3Cscript%3E&owner=everyone&x=1");
    expect(s).toEqual(DEFAULT_LIST_STATE);
  });

  it("the lessons tab is a valid tab", () => {
    // @spec: prompts/BP-05b-accounts-screens.md ACCTS.tab.lessons
    expect(listStateFromSearch("?tab=lessons").tab).toBe("lessons");
  });
});
