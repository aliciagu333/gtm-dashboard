/**
 * The one permissions map (BP-32, CC-22, UI-49, UI-50). Every row of docs/design/PERMISSIONS.md is here
 * with the same cells; `op` names the signed operation the row writes (null for read-only rows). The
 * screen asks canDo() and every device's merge asks decideCell(), so the button and the merge can never
 * disagree. Send approval is never delegable: delegations only unlock rows whose Admin cell is
 * "delegable", and those rows never include a send (D79, D80, GC-A10).
 */
import { PERMISSION_ROWS } from "./map-data";

export type Role = "owner" | "admin" | "member" | "viewer";
export type Cell = "allow" | "deny" | "own" | "delegable" | "flag" | "special";
export type Delegation = "keep_undo" | "proposals" | "unverified_ack";
export const DELEGATIONS: readonly Delegation[] = ["keep_undo", "proposals", "unverified_ack"];

export interface MapRow {
  area: string;
  action: string;
  op: string | null;
  cells: Record<Role, Cell>;
  /** More op types governed by the same row (e.g. reply.approve with the sequence approval row). */
  alsoOps?: string[];
  /** The delegation that unlocks a "delegable" cell. */
  delegation?: Delegation;
  /** The member flag that unlocks a "flag" cell. */
  flag?: string;
  /** How the merge enforces a "special" cell; anything not listed is refused. */
  special?: Partial<Record<Role, "allow" | "deny" | "own">>;
}

export const PERMISSION_MAP: readonly MapRow[] = PERMISSION_ROWS;

const BY_OP = new Map<string, MapRow>();
for (const r of PERMISSION_MAP) {
  for (const o of [r.op, ...(r.alsoOps ?? [])]) if (o) BY_OP.set(o, r);
}

export function rowForOp(op: string): MapRow | undefined {
  return BY_OP.get(op);
}

/** Contract rows (tests/contracts/registry.json) and the op each one writes (UI-50). */
export const CONTROL_OPS: Readonly<Record<string, string>> = {
  "PEOPLE.invite": "member.invite",
  "PEOPLE.role": "member.role",
  "PEOPLE.remove": "member.remove",
  "PEOPLE.delegate": "owner.delegate",
  "PEOPLE.kits": "member.kits",
  "DRAFT.propose": "proposal.send",
  "WS.redaction": "workspace.redaction",
  "AWAY.set": "owner.away",
  "ACCT.owner": "account.assign_owner",
  "COACH.note": "kit.coaching_note",
  "SHARE.level": "member.sharing_level",
  "OWNER.handoff": "owner.handoff",
  "AUDIT.export": "audit.export",
};

export interface CanDoOpts {
  /** The actor owns or created the item (F-S8-07a). */
  owned: boolean;
  /** Delegations the Owner granted this actor. */
  delegations: readonly string[];
  /** Member flags, e.g. compliance_reviewer. */
  flags?: readonly string[];
}

export type CanDo = { ok: true; delegated?: boolean } | { ok: false; display: "hidden" | "greyed"; reason: string };

/** The decision for one cell, shared by canDo (screen) and mergeOps (every device). */
export function decideCell(row: MapRow, role: Role, o: CanDoOpts): { ok: boolean; delegated?: boolean } {
  let cell: Cell | "allow" | "deny" | "own" = row.cells[role];
  if (cell === "special") cell = row.special?.[role] ?? "deny";
  switch (cell) {
    case "allow":
      return { ok: true };
    case "own":
      return { ok: o.owned };
    case "delegable":
      // Only the named non-send delegation unlocks it; "approve_sends" is never a valid grant.
      return row.delegation && role === "admin" && o.delegations.includes(row.delegation) ? { ok: true, delegated: true } : { ok: false };
    case "flag":
      return { ok: !!row.flag && (o.flags ?? []).includes(row.flag) };
    default:
      return { ok: false };
  }
}

export function canDo(role: Role, op: string, o: CanDoOpts, ownerName = "the Owner"): CanDo {
  const row = rowForOp(op);
  const d = row ? decideCell(row, role, o) : { ok: false };
  if (d.ok) return { ok: true, delegated: (d as { delegated?: boolean }).delegated };
  // Viewer: the control is hidden. Others: greyed with a reason (rule 35), never a bare disabled button.
  if (role === "viewer") return { ok: false, display: "hidden", reason: "View-only" };
  const ownerOnly = row && row.cells.owner === "allow" && row.cells[role] !== "own";
  return {
    ok: false,
    display: "greyed",
    reason: ownerOnly ? `Needs Owner — ask ${ownerName}` : row && row.cells[role] === "own" ? "Only for accounts you own" : "Not available for your role",
  };
}
