// BP-33 acceptance: agency client workspaces on BP-32's shared-Drive design (D661), isolation
// (F-S8-03), pending Owner and sign-off gates (F-S8-04, GC-A7), the cross-client counts list
// (F-S8-16) and one workspace database at a time.
//
// Seams (D665):
//   @/lib/agency/org        createAgency(drive, { name, ownerDevice }) -> { folderId };
//                           createClientWorkspace(drive, { agency, clientName, founderEmail, nowMs }) -> { folderId, attentionFileId, clientId };
//                           writeAttention(drive, { folderId, counts }); loadAttention(drive, { agencyFolderId }) -> rows;
//                           sharedSuppressionHashes(drive, { agencyFolderId }) -> string[]
//   @/lib/agency/workspaces createWorkspaceManager({ open, close }) -> { switchTo(id), maxOpen, current }
//   @/lib/agency/gates      sendBlockedReasons(db, ws) -> string[]; removeOwnerAsAdmin(db, ctx, { ws })
import { describe, expect, it } from "vitest";
import { openMemoryDb } from "../support/db";
import { createFakeSharedDrive } from "../support/shared-drive";
import { makeTeam, T0 } from "../support/team-keys";
import { ownerCtx, wsOf } from "../support/later";
import { createAgency, createClientWorkspace, writeAttention, loadAttention, sharedSuppressionHashes } from "@/lib/agency/org";
import { createWorkspaceManager } from "@/lib/agency/workspaces";
import { sendBlockedReasons, removeOwnerAsAdmin } from "@/lib/agency/gates";
import { chooseApprover, activatePendingOwner } from "@/lib/shared/setup";

const AGENCY = "ops@agency.example.com";
const NOW = () => {
  let t = T0;
  return () => (t += 1000);
};

describe("isolation between clients (F-S8-03)", () => {
  // @spec: prompts/BP-33-agency-client-workspaces.md "Given a user of client workspace X Then nothing from client Y is in X's database or Drive folder, except suppression hashes (F-S8-03)."
  it("client X's folder holds nothing of client Y; only hashed suppression crosses, as bare hashes", async () => {
    const drive = createFakeSharedDrive({ nowMs: NOW() });
    const team = await makeTeam();
    const agency = await createAgency(drive.as(AGENCY), { name: "North Agency", ownerDevice: team.keys.owner });
    const x = await createClientWorkspace(drive.as(AGENCY), { agency, clientName: "Acme", founderEmail: "founder@acme.example", nowMs: T0 });
    const y = await createClientWorkspace(drive.as(AGENCY), { agency, clientName: "Brightwell", founderEmail: "founder@brightwell.example", nowMs: T0 });
    await drive.as(AGENCY).createFile({ name: "notes.json", parent: y.folderId, content: JSON.stringify({ canary: "CLIENT-Y-CANARY", prospect: "pat@prospect-y.example" }) });
    const inX = await drive.as(AGENCY).listChildren(x.folderId);
    const xText = (await Promise.all(inX.map(async (f) => (await drive.as(AGENCY).getFile(f.id)).content))).join("\n");
    expect(xText).not.toContain("CLIENT-Y-CANARY");
    expect(xText).not.toContain("prospect-y.example");
    const agencyFiles = await drive.as(AGENCY).listChildren(agency.folderId);
    const agencyText = (await Promise.all(agencyFiles.map(async (f) => (await drive.as(AGENCY).getFile(f.id)).content))).join("\n");
    expect(agencyText).not.toContain("CLIENT-Y-CANARY");
    const hashes = await sharedSuppressionHashes(drive.as(AGENCY), { agencyFolderId: agency.folderId });
    for (const h of hashes) expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(drive.roleOf(x.folderId, "founder@brightwell.example")).toBeNull();
  });
});

describe("pending Owner and sign-off gate sends (F-S8-04, GC-A7)", () => {
  // @spec: prompts/BP-33-agency-client-workspaces.md "Given an agency-managed workspace with the Owner pending or sign-off missing Then nothing can send; Given the agency Admin trying to remove the Owner Then it is refused (F-S8-04, GC-A7)."
  it("pending Owner and missing sign-off each block sends; the agency Admin cannot remove the Owner", async () => {
    const db = await openMemoryDb();
    try {
      const ws = await wsOf(db);
      await db.query("update workspaces set agency_managed = true where id = $1", [ws]);
      await chooseApprover(db, ownerCtx(ws, { role: "admin" }), { choice: "someone_else", email: "founder@acme.example", nowMs: T0 });
      expect(await sendBlockedReasons(db, ws)).toEqual(expect.arrayContaining(["owner_pending", "signoff_missing"]));
      await activatePendingOwner(db, { ws, signedInEmail: "founder@acme.example", deviceId: "d-founder", nowMs: T0 + 1000 });
      expect(await sendBlockedReasons(db, ws)).toEqual(["signoff_missing"]);
      await db.query("update workspaces set signoff_logged_at = now() where id = $1", [ws]);
      expect(await sendBlockedReasons(db, ws)).toEqual([]);
      expect(await removeOwnerAsAdmin(db, ownerCtx(ws, { role: "admin" }), { ws })).toMatchObject({ ok: false });
      expect((await db.query<{ n: number }>("select count(*)::int as n from memberships where role = 'owner' and status = 'active'")).rows[0].n).toBe(1);
    } finally {
      await db.close();
    }
  });

  // @spec: prompts/BP-33-agency-client-workspaces.md "a client who never accepts leaves it blocked with \"waiting for {name}\""
  it("a client who never accepts leaves the workspace blocked with 'waiting for {name}'", async () => {
    const drive = createFakeSharedDrive({ nowMs: NOW() });
    const team = await makeTeam();
    const agency = await createAgency(drive.as(AGENCY), { name: "North Agency", ownerDevice: team.keys.owner });
    await createClientWorkspace(drive.as(AGENCY), { agency, clientName: "Acme", founderEmail: "founder@acme.example", nowMs: T0 });
    const rows = await loadAttention(drive.as(AGENCY), { agencyFolderId: agency.folderId });
    expect(rows[0]).toMatchObject({ clientName: "Acme", state: "waiting", label: "waiting for founder@acme.example" });
  });
});

describe("cross-client needs-attention list (F-S8-16, D661)", () => {
  // @spec: prompts/BP-33-agency-client-workspaces.md "Given the cross-client list Then it shows counts for every workspace the Admin can open and no content (F-S8-16)."
  it("counts only, for every client the Admin can open, with one listing call", async () => {
    const drive = createFakeSharedDrive({ nowMs: NOW() });
    const team = await makeTeam();
    const agency = await createAgency(drive.as(AGENCY), { name: "North Agency", ownerDevice: team.keys.owner });
    const clients = [];
    for (let i = 0; i < 3; i++) clients.push(await createClientWorkspace(drive.as(AGENCY), { agency, clientName: `Client ${i}`, founderEmail: `f${i}@c${i}.example`, nowMs: T0 }));
    for (const [i, c] of clients.entries()) await writeAttention(drive.as(AGENCY), { folderId: c.folderId, counts: { approvalsWaiting: i, replies: i + 1, risks: 0 } });
    const before = drive.requests.filter((r) => r.op === "list").length;
    const rows = await loadAttention(drive.as(AGENCY), { agencyFolderId: agency.folderId });
    expect(drive.requests.filter((r) => r.op === "list").length - before).toBe(1);
    expect(rows.map((r: { clientName: string }) => r.clientName).sort()).toEqual(["Client 0", "Client 1", "Client 2"]);
    for (const r of rows) expect(Object.keys(r).sort()).toEqual(["approvalsWaiting", "clientId", "clientName", "label", "replies", "risks", "state"]);
  });

  // @spec: prompts/BP-33-agency-client-workspaces.md "Given 30 client workspaces Then the cross-client list loads from counts files only and never opens more than one workspace database at a time (F-S8-16, D661)."
  it("switching through 30 workspaces never has more than one database open", async () => {
    let open = 0;
    let maxSeen = 0;
    const m = createWorkspaceManager({
      open: async (id: string) => {
        open++;
        maxSeen = Math.max(maxSeen, open);
        return { id, close: async () => void open-- };
      },
    });
    for (let i = 0; i < 30; i++) await m.switchTo(`ws-${i}`);
    await Promise.all([m.switchTo("ws-a"), m.switchTo("ws-b")]);
    expect(maxSeen).toBe(1);
    expect(open).toBe(1);
  });
});
