/**
 * Permissions map (PERMISSIONS.md, SCREENS_SPEC §0/§7). v1 has one founder per
 * workspace (D118): every control shown in BP-02 is the Owner's. The other roles' rules
 * live here so BP-32 (shared workspaces) only switches them on — they are not UI yet.
 * The rail/contract rule enforced now: the Viewer sees no Settings, and only the Owner
 * approves a send, approves a reply, bulk-approves or undoes an approval.
 */
export type Role = "owner" | "admin" | "member" | "viewer";
export type RailItem = "today" | "accounts" | "meetings" | "settings";
export type Perm = boolean | "own" | "delegable";

export const RAIL_ITEMS: readonly RailItem[] = ["today", "accounts", "meetings", "settings"] as const;

export function railItemsFor(role: Role): RailItem[] {
  // Viewer: control hidden for Settings (SCREENS_SPEC §7; interaction_contract SHELL.rail).
  return role === "viewer" ? ["today", "accounts", "meetings"] : [...RAIL_ITEMS];
}

// Faithful subset of the matrix. `true` = allowed, `false` = not allowed,
// "own" = only on items the user owns, "delegable" = only after the Owner grants it.
export const PERMISSIONS: Record<string, Partial<Record<Role, Perm>>> = {
  // Sending / approval — Owner only (GC-A1..A9).
  approve_sequence: { owner: true, admin: false, member: false, viewer: false },
  approve_reply: { owner: true, admin: false, member: false, viewer: false },
  bulk_approve: { owner: true, admin: false, member: false, viewer: false },
  undo_approval: { owner: true, admin: false, member: false, viewer: false },
  resume_after_health: { owner: true, admin: false, member: false, viewer: false },
  authorize_mailbox: { owner: true, admin: false, member: false, viewer: false },
  pause_sending: { owner: true, admin: true, member: false, viewer: false },
  lower_cap: { owner: true, admin: true, member: false, viewer: false },
  send_to_owner: { owner: false, admin: true, member: "own", viewer: false },
  propose_reply: { owner: true, admin: true, member: "own", viewer: false },
  // Drafts / research.
  create_draft: { owner: true, admin: true, member: "own", viewer: false },
  run_research: { owner: true, admin: true, member: true, viewer: false },
  // Accounts (BP-05b). v1 runs Owner only (D118); BP-32 switches the others on.
  decide_segment: { owner: true, admin: true, member: false, viewer: false },
  accounts_mine_all: { owner: false, admin: false, member: true, viewer: false },
  // Data.
  export_workspace: { owner: true, admin: false, member: false, viewer: false },
  export_audit: { owner: true, admin: true, member: false, viewer: false },
  // Settings / team.
  members_roles: { owner: true, admin: true, member: false, viewer: false },
  // BP-24: Settings and setup (the Viewer sees no Settings, SCREENS_SPEC §7).
  open_settings: { owner: true, admin: true, member: true, viewer: false },
  cost_cap: { owner: true, admin: true, member: false, viewer: false },
  // BP-27 (PERMISSIONS "Settings: slip thresholds"): Owner and Admin in the map; v1 runs Owner only (D118).
  edit_slip_thresholds: { owner: true, admin: true, member: false, viewer: false },
  // BP-27: kit extras (Ask the kit, artifacts, lookalikes, win/loss, stage patterns) are the Owner's in v1.
  kit_extras: { owner: true, admin: true, member: false, viewer: false },
  viewer_redaction: { owner: true, admin: false, member: false, viewer: false },
  // Available to every signed-in role (shell + reading).
  navigate: { owner: true, admin: true, member: true, viewer: true },
  switch_workspace: { owner: true, admin: true, member: true, viewer: true },
  view_activity: { owner: true, admin: true, member: true, viewer: true },
  sign_out: { owner: true, admin: true, member: true, viewer: true },
  view_lessons: { owner: true, admin: true, member: true, viewer: true },
};

export function can(role: Role, action: string): Perm {
  const row = PERMISSIONS[action];
  if (!row || !(role in row)) return false;
  return row[role] ?? false;
}
