// Contracts wave CT-W (D203): every page route, rail slot, Today section and Settings section
// the remaining prompts add, with the prompt that owns it. Fixed up front so parallel prompts
// never fight over a URL or a place on screen. The app is a static export: no dynamic or
// intercepting routes (UI-32); a detail page reads a search param (e.g. /accounts/view?id=…).
// tests/unit/contracts/routes.test.ts checks src/app against this list.
import type { RailItem } from "@/lib/ui/permissions";

export interface RouteEntry {
  path: string;
  /** Prompt that creates the page. */
  home: string;
  /** Rail item marked current on this page; null for pages outside the rail. */
  rail: RailItem | null;
  /** Prompts that add to the page after its home. */
  adds?: readonly string[];
  /** Search params the page reads (never path segments). */
  params?: readonly string[];
  /** Test-only page that a later prompt removes. */
  removedBy?: string;
}

export const ROUTES: readonly RouteEntry[] = [
  { path: "/", home: "BP-02", rail: "today", adds: ["BP-08", "BP-10", "BP-12b", "BP-14", "BP-15", "BP-17", "BP-18", "BP-19", "BP-24"] },
  { path: "/settings", home: "BP-02", rail: "settings", params: ["section"], adds: ["BP-08", "BP-11", "BP-12a", "BP-12b", "BP-13", "BP-14", "BP-15", "BP-19", "BP-23", "BP-30", "BP-32"] },
  { path: "/data", home: "BP-01b", rail: null, adds: ["BP-23", "BP-31"] },
  { path: "/diagnostics", home: "BP-01a", rail: null },
  { path: "/gallery", home: "BP-02", rail: null },
  { path: "/privacy", home: "BP-09b", rail: null, adds: ["BP-11", "BP-24", "BP-31"] },
  { path: "/terms", home: "BP-09b", rail: null },
  { path: "/test/bulk-run", home: "BP-03d", rail: null, removedBy: "BP-05b" },
  { path: "/setup", home: "BP-04a", rail: null, params: ["step"], adds: ["BP-04b", "BP-05a", "BP-10", "BP-11", "BP-16", "BP-24"] },
  { path: "/accounts", home: "BP-05b", rail: "accounts", params: ["tab"], adds: ["BP-19", "BP-25", "BP-29"] },
  { path: "/accounts/view", home: "BP-05b", rail: "accounts", params: ["id"], adds: ["BP-06", "BP-07", "BP-25"] },
  { path: "/replies", home: "BP-15", rail: "today", params: ["id"], adds: ["BP-26"] },
  { path: "/linkedin", home: "BP-14", rail: "today" },
  { path: "/meetings", home: "BP-17", rail: "meetings", params: ["view", "id"], adds: ["BP-16", "BP-18", "BP-27", "BP-30"] },
  // BP-33 (D666): the contract registry and tests-first e2e name /agency and /signoff; "/clients" retired.
  { path: "/agency", home: "BP-33", rail: "settings" },
  { path: "/agency/billing", home: "BP-33", rail: "settings" },
  { path: "/signoff", home: "BP-33", rail: null, params: ["f"] },
];

/** Today sections, top to bottom (SCREENS_SPEC §1), with the prompt that fills each. */
export const TODAY_SECTIONS = [
  { id: "header", home: "BP-08", adds: ["BP-24"] },
  { id: "blockers", home: "BP-08", adds: ["BP-11", "BP-12a", "BP-13"] },
  { id: "since_you_left", home: "BP-08" },
  { id: "first_value", home: "BP-10" },
  { id: "needs_you.replies", home: "BP-15" },
  { id: "needs_you.linkedin", home: "BP-14" },
  { id: "needs_you.next_24h", home: "BP-17" },
  { id: "needs_you.approve", home: "BP-09" },
  { id: "agent_asks", home: "BP-08" },
  { id: "review_deck", home: "BP-08", adds: ["BP-09", "BP-15"] },
  { id: "deals_attention", home: "BP-18" },
  { id: "last_week", home: "BP-19" },
  { id: "status_strip", home: "BP-12b" },
] as const;

/** Settings sections: /settings?section=<id>. */
export const SETTINGS_SECTIONS = [
  { id: "basics", home: "BP-04a" },
  { id: "keys", home: "BP-08" },
  { id: "legal_identity", home: "BP-11" },
  { id: "sending_health", home: "BP-11" },
  { id: "sending_limit", home: "BP-12a" },
  { id: "pause", home: "BP-12b" },
  { id: "suppression", home: "BP-13" },
  { id: "linkedin", home: "BP-14" },
  { id: "replies_ai", home: "BP-15" },
  { id: "booking", home: "BP-16" },
  { id: "north_star", home: "BP-19" },
  { id: "notifications", home: "BP-23" },
  { id: "recording", home: "BP-30" },
  { id: "members", home: "BP-32" },
  { id: "signoff", home: "BP-33" },
  { id: "client-view", home: "BP-33" },
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]["id"];
export const settingsHref = (id: SettingsSectionId): string => `/settings?section=${id}`;
