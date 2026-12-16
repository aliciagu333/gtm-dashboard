// BP-32 helpers for signed operations: a team of certified devices and op builders over the seams in
// @/lib/shared/merge (D651, D654). Kept separate from the merge so the builder can widen it (D145).
import { createDeviceKey, issueCertificates, signOp, examplePayload } from "@/lib/shared/merge";

export const T0 = Date.parse("2026-12-10T17:00:00Z");
export type Role = "owner" | "admin" | "member" | "viewer";
export const USERS: Record<Role, string> = { owner: "u-owner", admin: "u-admin", member: "u-member", viewer: "u-viewer" };

export async function makeTeam(o: { delegations?: string[]; flags?: Partial<Record<Role, string[]>> } = {}) {
  const keys = {
    owner: await createDeviceKey(),
    admin: await createDeviceKey(),
    member: await createDeviceKey(),
    viewer: await createDeviceKey(),
  };
  const members = (Object.keys(keys) as Role[]).map((role) => ({ userId: USERS[role], role, deviceId: keys[role].deviceId, publicKey: keys[role].publicKey, flags: o.flags?.[role] ?? [] }));
  const certs = await issueCertificates(keys.owner, { seq: 1, issuedAtMs: T0 - 1000, members, delegations: (o.delegations ?? []).map((power) => ({ userId: USERS.admin, power })) });
  return { keys, members, certs, pinnedOwnerKey: keys.owner.publicKey };
}

let counter = 0;
export async function op(
  team: Awaited<ReturnType<typeof makeTeam>>,
  role: Role,
  type: string,
  o: { target?: { kind: string; id: string }; payload?: Record<string, unknown>; atMs?: number; key?: Awaited<ReturnType<typeof createDeviceKey>> } = {},
) {
  const key = o.key ?? team.keys[role];
  const at = o.atMs ?? T0;
  return signOp(key, {
    type,
    actorUserId: USERS[role],
    deviceId: key.deviceId,
    hlc: `${String(at).padStart(15, "0")}:${String(++counter).padStart(6, "0")}:${key.deviceId}`,
    target: o.target ?? { kind: "account", id: "A1" },
    payload: o.payload ?? examplePayload(type),
  });
}
