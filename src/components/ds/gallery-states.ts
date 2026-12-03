/**
 * The edge-state matrix (CC-13). Every design-system component declares the states it is
 * shown in on the gallery route, so the axe, reflow and keyboard runs cover each state —
 * not just the happy path. The gallery renders each component in each of these states.
 */
export const REQUIRED_STATES = ["empty", "loading", "error", "full", "long-text"] as const;
export type GalleryState = (typeof REQUIRED_STATES)[number];

export interface GalleryEntry {
  component: string;
  states: GalleryState[];
}

const ALL: GalleryState[] = [...REQUIRED_STATES];

export const GALLERY_STATES: GalleryEntry[] = [
  { component: "GlanceCell", states: [...ALL] },
  { component: "StatusWord", states: [...ALL] },
  { component: "DecisionPanel", states: [...ALL] },
  { component: "EvidenceList", states: [...ALL] },
  { component: "Disclosure", states: [...ALL] },
  { component: "Info", states: [...ALL] },
  { component: "EmptyState", states: [...ALL] },
  { component: "UndoToast", states: [...ALL] },
  { component: "ActivityLog", states: [...ALL] },
  { component: "Chart", states: [...ALL] },
  { component: "StackTable", states: [...ALL] },
  { component: "FieldError", states: [...ALL] },
  { component: "MeetingCard", states: [...ALL] },
  { component: "WorkspaceSwitcher", states: [...ALL] },
  { component: "NewVersionBanner", states: [...ALL] },
];
