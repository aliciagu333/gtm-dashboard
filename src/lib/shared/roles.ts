/** Roles the action wrapper allows for one op, read from the one permissions map (CC-22). */
import { canDo, type Role } from "@/lib/permissions/map";

const ROLES: Role[] = ["owner", "admin", "member", "viewer"];

export function rolesFor(op: string, owned = false): Role[] {
  return ROLES.filter((r) => canDo(r, op, { owned, delegations: [] }).ok);
}

export const normEmail = (e: string) => e.trim().toLowerCase();
export const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normEmail(e));
export const newId = () => globalThis.crypto.randomUUID();
