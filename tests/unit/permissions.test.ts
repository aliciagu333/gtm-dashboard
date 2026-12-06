import { describe, expect, it } from "vitest";
import { railItemsFor, can, RAIL_ITEMS } from "@/lib/ui/permissions";

// PERMISSIONS.md + SCREENS_SPEC §0/§7. v1 has one founder (Owner); the other roles'
// rules live in the map for BP-32 but are not switched on. The rail/contract rule:
// Viewer sees no Settings; only the Owner approves a send or undoes an approval.
describe("permissions map matches PERMISSIONS.md", () => {
  it("the Owner rail shows Today, Accounts, Meetings and Settings", () => {
    expect(railItemsFor("owner")).toEqual(["today", "accounts", "meetings", "settings"]);
    expect(RAIL_ITEMS).toContain("settings");
  });

  it("a Viewer's rail has no Settings", () => {
    expect(railItemsFor("viewer")).toEqual(["today", "accounts", "meetings"]);
  });

  it("only the Owner may approve a send, approve a reply, bulk approve or undo an approval", () => {
    for (const action of ["approve_sequence", "approve_reply", "bulk_approve", "undo_approval"]) {
      expect(can("owner", action)).toBe(true);
      expect(can("admin", action)).toBe(false);
      expect(can("member", action)).toBe(false);
      expect(can("viewer", action)).toBe(false);
    }
  });

  it("every signed-in role may navigate, switch workspace, view activity and sign out", () => {
    for (const role of ["owner", "admin", "member", "viewer"] as const) {
      expect(can(role, "navigate")).toBe(true);
      expect(can(role, "switch_workspace")).toBe(true);
      expect(can(role, "view_activity")).toBe(true);
      expect(can(role, "sign_out")).toBe(true);
    }
  });

  it("the Owner and Admin may pause sending; Member and Viewer may not", () => {
    expect(can("owner", "pause_sending")).toBe(true);
    expect(can("admin", "pause_sending")).toBe(true);
    expect(can("member", "pause_sending")).toBe(false);
    expect(can("viewer", "pause_sending")).toBe(false);
  });
});
