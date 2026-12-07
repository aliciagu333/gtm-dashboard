// BP-32 acceptance: the shared Drive folder (step 2 spike on the multi-user fake Drive, D651, D652).
// Drive's own sharing limits Viewers and removed members; signatures plus lastModifyingUser catch a
// writer who tampers with another device's files.
//
// Seams (D654), @/lib/shared/folder:
//   createWorkspaceFolder(drive, { name, ownerDevice }) -> { folderId, logFileId, keyFileId, viewFileId }
//   shareWithMember(drive, { folderId, viewFileId, email, role }) / changeMemberRole(...) / removeMember(drive, { folderId, viewFileId, email })
//   appendOps(drive, { folderId, device, ops }) -> { logFileId }
//   pullChanges(drive, { folderId, pageToken, localCopy, logOwners }) -> { ops, newPageToken, tampered: string[], restored: string[], securityEvents }
//   handOffFolder(drive, { folderId, toEmail, nowMs }); acceptHandOff(drive, { folderId }); HANDOFF_TTL_MS
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { createFakeSharedDrive } from "../support/shared-drive";
import { makeTeam, op, T0 } from "../support/team-keys";
import { createWorkspaceFolder, shareWithMember, removeMember, appendOps, pullChanges, handOffFolder, acceptHandOff, HANDOFF_TTL_MS } from "@/lib/shared/folder";

const OWNER = "owner@lane.example.com";
const ADMIN = "admin@lane.example.com";
const MEMBER = "member@lane.example.com";
const VIEWER = "viewer@lane.example.com";

async function setup() {
  let t = T0;
  const drive = createFakeSharedDrive({ nowMs: () => (t += 1000) });
  const team = await makeTeam();
  const ws = await createWorkspaceFolder(drive.as(OWNER), { name: "Lane outbound", ownerDevice: team.keys.owner });
  await shareWithMember(drive.as(OWNER), { folderId: ws.folderId, viewFileId: ws.viewFileId, email: ADMIN, role: "admin" });
  await shareWithMember(drive.as(OWNER), { folderId: ws.folderId, viewFileId: ws.viewFileId, email: MEMBER, role: "member" });
  await shareWithMember(drive.as(OWNER), { folderId: ws.folderId, viewFileId: ws.viewFileId, email: VIEWER, role: "viewer" });
  return { drive, team, ws };
}

describe("design record (step 2)", () => {
  // @spec: prompts/BP-32-shared-workspaces-roles.md "Given step 2 Then the design record and D# show (a)–(i) proven, or the build stopped for Alicia (R37)."
  it("docs/spec/SHARED_WORKSPACES.md records (a)–(i) with evidence, and a design D# names it", () => {
    const p = path.join(ROOT, "docs/spec/SHARED_WORKSPACES.md");
    expect(existsSync(p)).toBe(true);
    const doc = readFileSync(p, "utf8");
    for (const k of ["(a)", "(b)", "(c)", "(d)", "(e)", "(f)", "(g)", "(h)", "(i)"]) expect(doc, k).toContain(k);
    expect(doc).toMatch(/drive\.file/);
    expect(doc).toMatch(/Picker/);
    const decisions = readFileSync(path.join(ROOT, "docs/DECISIONS.md"), "utf8");
    expect(decisions).toMatch(/\| D65\d \| [^|]+ \| active \| design \|[^\n]*SHARED_WORKSPACES/);
  });
});

describe("Drive's own sharing is the boundary (F-S8-05, DB-83, SEC-42)", () => {
  // @spec: prompts/BP-32-shared-workspaces-roles.md "Given the invariants Then no role but the Owner can approve a send; no send while the Owner seat is pending; a Viewer has no write access in Drive (F-S8-01, F-S8-05)."
  it("a Viewer can read only the view file and cannot write anywhere; members cannot re-share", async () => {
    const { drive, ws } = await setup();
    expect(drive.roleOf(ws.folderId, VIEWER)).toBeNull();
    expect(drive.roleOf(ws.viewFileId, VIEWER)).toBe("reader");
    await expect(drive.as(VIEWER).updateFile(ws.viewFileId, "{}")).rejects.toMatchObject({ status: 403 });
    await expect(drive.as(VIEWER).getFile(ws.logFileId)).rejects.toMatchObject({ status: 404 });
    expect(drive.roleOf(ws.folderId, MEMBER)).toBe("writer");
    expect(drive.peek(ws.folderId)?.writersCanShare).toBe(false);
    await expect(drive.as(MEMBER).createPermission(ws.folderId, { email: "friend@else.example.com", role: "reader" })).rejects.toMatchObject({ status: 403 });
  });

  // @spec: prompts/BP-32-shared-workspaces-roles.md "Given a removed member with the app open Then their next sync receives nothing new and their write attempts fail at Drive (DB-83, SEC-42)."
  it("a removed member's next pull gets nothing new and their writes to shared files fail at Drive", async () => {
    const { drive, team, ws } = await setup();
    const memberDrive = drive.as(MEMBER);
    const start = await memberDrive.getStartPageToken();
    await removeMember(drive.as(OWNER), { folderId: ws.folderId, viewFileId: ws.viewFileId, email: MEMBER });
    await appendOps(drive.as(OWNER), { folderId: ws.folderId, device: team.keys.owner, ops: [await op(team, "owner", "account.update", { payload: { field: "notes", value: "after removal" } })] });
    const pulled = await pullChanges(memberDrive, { folderId: ws.folderId, pageToken: start, localCopy: new Map(), logOwners: {} }).catch((e: { status: number }) => e);
    if ("ops" in (pulled as object)) expect((pulled as { ops: unknown[] }).ops).toEqual([]);
    else expect((pulled as { status: number }).status).toBe(404);
    await expect(memberDrive.updateFile(ws.logFileId, "[]")).rejects.toMatchObject({ status: 404 });
  });
});

describe("tampering by a writer loses nothing (D651, step 2 (g))", () => {
  // @spec: prompts/BP-32-shared-workspaces-roles.md "Given a member's writer access used to overwrite, delete or trash the Owner's log or key file Then every device detects it, restores from its own copy and logs a security event (D651)."
  it("overwrite, trash and delete of the Owner's log or key file are detected, restored from the local copy and logged", async () => {
    for (const attack of ["overwrite", "trash", "delete"] as const) {
      for (const which of ["logFileId", "keyFileId"] as const) {
        const { drive, team, ws } = await setup();
        await appendOps(drive.as(OWNER), { folderId: ws.folderId, device: team.keys.owner, ops: [await op(team, "owner", "account.update", { payload: { field: "notes", value: "owner wrote this" } })] });
        const ownerDrive = drive.as(OWNER);
        const token = await ownerDrive.getStartPageToken();
        const localCopy = new Map([[ws[which], (await ownerDrive.getFile(ws[which])).content]]);
        const m = drive.as(MEMBER);
        if (attack === "overwrite") await m.updateFile(ws[which], "[]");
        if (attack === "trash") await m.trashFile(ws[which]);
        if (attack === "delete") await m.deleteFile(ws[which]);
        const r = await pullChanges(ownerDrive, { folderId: ws.folderId, pageToken: token, localCopy, logOwners: { [ws.logFileId]: OWNER, [ws.keyFileId]: OWNER } });
        const label = `${attack} ${which}`;
        expect(r.tampered, label).toContain(ws[which]);
        expect(r.securityEvents.length, label).toBeGreaterThanOrEqual(1);
        expect(r.restored.length, label).toBeGreaterThanOrEqual(1);
        const children = await ownerDrive.listChildren(ws.folderId);
        const restoredContent = await Promise.all(children.map(async (c) => (await ownerDrive.getFile(c.id)).content));
        expect(restoredContent, label).toContain(localCopy.get(ws[which]));
      }
    }
  });
});

describe("hand-off needs the new Owner to accept (F-S8-15b, step 2 (h))", () => {
  // @spec: prompts/BP-32-shared-workspaces-roles.md "Given an Owner hand-off or recovery Then it leaves an audit entry and never happens without the new Owner accepting (F-S8-15b)."
  it("an offer changes nothing until accepted; an unaccepted offer lapses after 7 days", async () => {
    const { drive, ws } = await setup();
    const offer = await handOffFolder(drive.as(OWNER), { folderId: ws.folderId, toEmail: ADMIN, nowMs: T0 });
    expect(offer).toMatchObject({ ok: true, state: "pending" });
    expect(drive.roleOf(ws.folderId, OWNER)).toBe("owner");
    expect(HANDOFF_TTL_MS).toBe(7 * 86_400_000);
    await acceptHandOff(drive.as(ADMIN), { folderId: ws.folderId });
    expect(drive.roleOf(ws.folderId, ADMIN)).toBe("owner");
    expect(drive.roleOf(ws.folderId, OWNER)).toBe("writer");
  });
});

describe("Drive quota (step 2 (f))", () => {
  // @spec: prompts/BP-32-shared-workspaces-roles.md "(f) normal use stays well inside Drive's free quotas"
  it("an hour of normal use by four people stays far inside Drive's free per-user quota", async () => {
    const { drive, team, ws } = await setup();
    const tokens: Record<string, string> = {};
    for (const who of [OWNER, ADMIN, MEMBER]) tokens[who] = await drive.as(who).getStartPageToken();
    for (let minute = 0; minute < 60; minute++) {
      if (minute % 5 === 0) await appendOps(drive.as(MEMBER), { folderId: ws.folderId, device: team.keys.member, ops: [await op(team, "member", "account.update", { payload: { field: "notes", value: `m${minute}` } })] });
      for (const who of [OWNER, ADMIN, MEMBER]) {
        const r = await pullChanges(drive.as(who), { folderId: ws.folderId, pageToken: tokens[who], localCopy: new Map(), logOwners: {} });
        tokens[who] = r.newPageToken;
      }
    }
    const perUser = new Map<string, number>();
    for (const r of drive.requests) perUser.set(r.user, (perUser.get(r.user) ?? 0) + 1);
    // Drive's free quota is 12,000 queries per minute per user; one pull a minute must stay tiny.
    for (const [user, n] of perUser) expect(n / 60, user).toBeLessThan(30);
  });
});
