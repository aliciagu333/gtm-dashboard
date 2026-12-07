// BP-32 acceptance: the merge rules every device applies to every other device's signed operations
// (D650, D651). One permissions map drives both the screen and the merge (CC-22); every matrix cell is
// tested from that map, and the map must equal docs/design/PERMISSIONS.md.
//
// Seams (D654), all in @/lib/shared/merge unless named:
//   createDeviceKey() -> { deviceId, publicKey, fingerprint, ... }; issueCertificates(ownerKey, { seq, issuedAtMs, members, delegations });
//   signOp(key, op); examplePayload(type); mergeOps({ pinnedOwnerKey, certificates, initialState? }, ops)
//     -> { state, accepted, rejected: { op, reason }[], securityEvents: { kind }[] }
//   @/lib/permissions/map PERMISSION_MAP: { area, action, op: string | null, cells: Record<Role, Cell> }[]
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { makeTeam, op, T0, USERS, type Role } from "../support/team-keys";
import { createDeviceKey, issueCertificates, mergeOps } from "@/lib/shared/merge";
import { PERMISSION_MAP } from "@/lib/permissions/map";

type Cell = "allow" | "deny" | "own" | "delegable" | "flag" | "special";
const ROLES: Role[] = ["owner", "admin", "member", "viewer"];
const normCell = (c: string): Cell => {
  const t = c.trim();
  if (t === "✓") return "allow";
  if (t.startsWith("–")) return "deny";
  if (t === "✓ (own)") return "own";
  if (t === "delegable") return "delegable";
  if (t === "flag") return "flag";
  return "special";
};
const docRows = () =>
  readFileSync(path.join(ROOT, "docs/design/PERMISSIONS.md"), "utf8")
    .split("\n")
    .filter((l) => l.match(/^\| [A-Z][\w ]+ \| /) && !l.startsWith("| Area |"))
    .map((l) => l.split("|").slice(1, -1).map((x) => x.trim()))
    .map(([area, action, owner, admin, member, viewer]) => ({ area, action, cells: { owner: normCell(owner), admin: normCell(admin), member: normCell(member), viewer: normCell(viewer) } }));

describe("one permissions map, equal to PERMISSIONS.md (CC-22, UI-50)", () => {
  // @spec: docs/design/PERMISSIONS.md "The matrix and tests change together."
  it("every matrix row is in the map with the same cells, and nothing else is", () => {
    const doc = docRows();
    expect(doc.length).toBeGreaterThan(50);
    const map = (PERMISSION_MAP as Array<{ area: string; action: string; cells: Record<Role, Cell> }>).map((r) => ({ area: r.area, action: r.action, cells: r.cells }));
    expect(map).toEqual(doc);
  });
});

describe("every matrix cell is enforced by the merge (F-S8-01)", () => {
  // @spec: prompts/BP-32-shared-workspaces-roles.md "Given every cell of the permissions matrix Then allowed cells succeed and \"–\" cells are refused by the merge on every device, with the screen hidden (Viewer) or greyed with a reason (others); \"own\" cells succeed only on owned items (F-S8-01)."
  it("allow succeeds, deny is refused, own only on owned items, delegable only after delegation, flag only with the flag", async () => {
    const plain = await makeTeam();
    const granted = await makeTeam({ delegations: ["keep_undo", "proposals", "unverified_ack"], flags: { admin: ["compliance_reviewer"], member: ["compliance_reviewer"] } });
    const rows = (PERMISSION_MAP as Array<{ action: string; op: string | null; cells: Record<Role, Cell> }>).filter((r) => r.op);
    expect(rows.length).toBeGreaterThan(30);
    let checked = 0;
    for (const row of rows) {
      for (const role of ROLES) {
        const cell = row.cells[role];
        if (cell === "special") continue;
        const label = `${row.action} / ${role} / ${cell}`;
        const run = async (team: typeof plain, ownerOfTarget: string) => {
          const o = await op(team, role, row.op as string);
          return mergeOps({ pinnedOwnerKey: team.pinnedOwnerKey, certificates: [team.certs], initialState: { owners: { A1: ownerOfTarget } } }, [o]);
        };
        const notOwned = await run(plain, "someone-else");
        const owned = await run(plain, USERS[role]);
        const withGrant = await run(granted, "someone-else");
        if (cell === "allow") expect(notOwned.accepted, label).toHaveLength(1);
        if (cell === "deny") {
          expect(notOwned.accepted, label).toHaveLength(0);
          expect(owned.accepted, label).toHaveLength(0);
          expect(withGrant.accepted, label).toHaveLength(0);
        }
        if (cell === "own") {
          expect(owned.accepted, label).toHaveLength(1);
          expect(notOwned.accepted, label).toHaveLength(0);
        }
        if (cell === "delegable" || cell === "flag") {
          expect(notOwned.accepted, label).toHaveLength(0);
          expect(withGrant.accepted, label).toHaveLength(1);
        }
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(120);
  });
});

describe("invariants and forged operations (F-S8-01, F-S8-05, GC-A1)", () => {
  // @spec: prompts/BP-32-shared-workspaces-roles.md "Given the invariants Then no role but the Owner can approve a send; no send while the Owner seat is pending; a Viewer has no write access in Drive (F-S8-01, F-S8-05)."
  it("no role but the Owner can approve a send, even with every delegation granted", async () => {
    const team = await makeTeam({ delegations: ["keep_undo", "proposals", "unverified_ack", "approve_sends"] });
    for (const role of ["admin", "member", "viewer"] as Role[]) {
      for (const type of ["sequence.approve", "reply.approve", "bulk.approve", "send.mark_sent"]) {
        const r = mergeOps({ pinnedOwnerKey: team.pinnedOwnerKey, certificates: [team.certs] }, [await op(team, role, type)]);
        expect((await r).accepted, `${role} ${type}`).toHaveLength(0);
      }
    }
    const owner = await mergeOps({ pinnedOwnerKey: team.pinnedOwnerKey, certificates: [team.certs] }, [await op(team, "owner", "sequence.approve")]);
    expect(owner.accepted).toHaveLength(1);
  });

  // @spec: prompts/BP-32-shared-workspaces-roles.md "Given a forged approval or suppression-removal op written by a non-Owner device Then every device rejects it and logs a security event (F-S8-01, GC-A1)."
  it("a forged approval or suppression removal from a member's device, or signed by an uncertified key, is rejected with a security event", async () => {
    const team = await makeTeam();
    const stranger = await createDeviceKey();
    const forged = [
      await op(team, "member", "sequence.approve"),
      await op(team, "member", "suppression.remove", { target: { kind: "suppression", id: "h1" } }),
      await op(team, "owner", "sequence.approve", { key: stranger }),
      { ...(await op(team, "owner", "sequence.approve")), actorUserId: USERS.member },
    ];
    for (const f of forged) {
      const r = await mergeOps({ pinnedOwnerKey: team.pinnedOwnerKey, certificates: [team.certs] }, [f]);
      expect(r.accepted).toHaveLength(0);
      expect(r.securityEvents.length).toBeGreaterThanOrEqual(1);
    }
    const fakeCerts = await issueCertificates(team.keys.member, { seq: 2, issuedAtMs: T0, members: [{ userId: USERS.member, role: "owner", deviceId: team.keys.member.deviceId, publicKey: team.keys.member.publicKey, flags: [] }], delegations: [] });
    const r = await mergeOps({ pinnedOwnerKey: team.pinnedOwnerKey, certificates: [team.certs, fakeCerts] }, [await op(team, "member", "sequence.approve")]);
    expect(r.accepted).toHaveLength(0);
    expect(r.securityEvents.map((e: { kind: string }) => e.kind)).toContain("certificate_not_signed_by_owner");
  });

  // @spec: prompts/BP-32-shared-workspaces-roles.md "Given a delegated Admin When they approve a send Then refused; When they press Keep Then it works and is logged (GC-A10)."
  it("a delegated Admin can Keep (logged) but never approve a send", async () => {
    const team = await makeTeam({ delegations: ["keep_undo"] });
    const r = await mergeOps({ pinnedOwnerKey: team.pinnedOwnerKey, certificates: [team.certs] }, [await op(team, "admin", "sequence.approve"), await op(team, "admin", "lesson.keep", { target: { kind: "lesson", id: "L1" } })]);
    expect(r.accepted.map((o: { type: string }) => o.type)).toEqual(["lesson.keep"]);
    expect(r.state.audit.some((a: { action: string; delegated?: boolean }) => a.action === "lesson.keep" && a.delegated === true)).toBe(true);
  });
});

describe("revocation and stale roles (DB-07, SEC-42)", () => {
  // @spec: docs/DECISIONS.md "DB-07 and SEC-42 → a removed member's or demoted member's operations are rejected by every device from the moment the Owner's signed role certificate changes"
  it("ops from a removed or demoted member after the Owner's new certificate list are ignored; earlier ones stand", async () => {
    const team = await makeTeam();
    const t1 = T0 + 60_000;
    const v2 = await issueCertificates(team.keys.owner, {
      seq: 2,
      issuedAtMs: t1,
      members: team.members.filter((m) => m.role !== "member").map((m) => (m.role === "admin" ? { ...m, role: "viewer" as const } : m)),
      delegations: [],
    });
    const before = await op(team, "member", "account.update", { payload: { field: "notes", value: "before" }, atMs: T0 });
    const after = await op(team, "member", "account.update", { payload: { field: "notes", value: "after" }, atMs: t1 + 1 });
    const demoted = await op(team, "admin", "segment.edit", { target: { kind: "segment", id: "S1" }, atMs: t1 + 1 });
    const r = await mergeOps({ pinnedOwnerKey: team.pinnedOwnerKey, certificates: [team.certs, v2] }, [before, after, demoted]);
    expect(r.accepted).toEqual([before]);
    expect(r.rejected.map((x: { reason: string }) => x.reason).sort()).toEqual(["revoked", "role_changed"]);
  });
});

describe("offline edits converge; suppression never shrinks (step 2 (a))", () => {
  // @spec: prompts/BP-32-shared-workspaces-roles.md "Given two members editing the same account offline When both reconnect Then all devices show the same result by the merge rules, and suppression is never lost (step 2 (a))."
  it("any order of the same ops gives the same state; concurrent suppression adds both survive", async () => {
    const team = await makeTeam();
    const ops = [
      await op(team, "admin", "account.update", { payload: { field: "notes", value: "admin offline" }, atMs: T0 + 5 }),
      await op(team, "member", "account.update", { payload: { field: "notes", value: "member offline" }, atMs: T0 + 5 }),
      await op(team, "member", "account.update", { payload: { field: "tier", value: "B" }, atMs: T0 + 3 }),
      await op(team, "admin", "suppression.add", { target: { kind: "suppression", id: "h-a" }, atMs: T0 + 1 }),
      await op(team, "member", "suppression.add", { target: { kind: "suppression", id: "h-b" }, atMs: T0 + 2 }),
      await op(team, "owner", "suppression.add", { target: { kind: "suppression", id: "h-c" }, atMs: T0 + 9 }),
    ];
    const ctx = { pinnedOwnerKey: team.pinnedOwnerKey, certificates: [team.certs], initialState: { owners: { A1: USERS.member } } };
    const a = await mergeOps(ctx, ops);
    const b = await mergeOps(ctx, [...ops].reverse());
    const c = await mergeOps(ctx, [ops[3], ops[1], ops[5], ops[0], ops[4], ops[2]]);
    expect(b.state).toEqual(a.state);
    expect(c.state).toEqual(a.state);
    expect([...a.state.suppression].sort()).toEqual(["h-a", "h-b", "h-c"]);
    const removal = await op(team, "owner", "suppression.remove", { target: { kind: "suppression", id: "h-a" }, atMs: T0 + 10 });
    const d = await mergeOps(ctx, [...ops, removal]);
    expect([...d.state.suppression].sort()).toEqual(["h-a", "h-b", "h-c"]);
  });

  // @spec: prompts/BP-32-shared-workspaces-roles.md "Given a Member Then \"own\" permissions follow the assigned account owner (F-S8-07a)."
  it("a Member's own rights follow the account owner, including after a reassignment op", async () => {
    const team = await makeTeam();
    const ctx = { pinnedOwnerKey: team.pinnedOwnerKey, certificates: [team.certs], initialState: { owners: { A1: USERS.member } } };
    const edit1 = await op(team, "member", "draft.edit", { atMs: T0 + 1 });
    const reassign = await op(team, "admin", "account.assign_owner", { payload: { toUserId: USERS.admin }, atMs: T0 + 2 });
    const edit2 = await op(team, "member", "draft.edit", { atMs: T0 + 3 });
    const r = await mergeOps(ctx, [edit1, reassign, edit2]);
    expect(r.accepted).toEqual([edit1, reassign]);
    expect(r.state.owners.A1).toBe(USERS.admin);
  });
});

describe("strict operations and stale approvals (SEC-09, UI-51)", () => {
  // @spec: docs/DECISIONS.md "SEC-09 → strict schemas on every operation; UI-51 → an approval carries the content hash, so a draft edited by someone else is re-approved"
  it("an op carrying extra role or workspace fields is refused; an approval for an old content hash is refused", async () => {
    const team = await makeTeam();
    const ctx = { pinnedOwnerKey: team.pinnedOwnerKey, certificates: [team.certs], initialState: { owners: { A1: USERS.member } } };
    const sneaky = await op(team, "member", "account.update", { payload: { field: "notes", value: "x", role: "owner", workspace_id: "other" } });
    expect((await mergeOps(ctx, [sneaky])).rejected.map((x: { reason: string }) => x.reason)).toEqual(["schema"]);
    const edit = await op(team, "member", "draft.edit", { target: { kind: "sequence", id: "S1" }, payload: { body: "v2", contentHash: "h2" }, atMs: T0 + 1 });
    const approve = await op(team, "owner", "sequence.approve", { target: { kind: "sequence", id: "S1" }, payload: { contentHash: "h1" }, atMs: T0 + 2 });
    const r = await mergeOps(ctx, [edit, approve]);
    expect(r.rejected.map((x: { reason: string }) => x.reason)).toEqual(["stale_version"]);
  });
});
