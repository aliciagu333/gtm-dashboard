// DB-83 (home BP-32, re-scoped by D650): "Remove" revokes the Drive permission at once, so a device that
// keeps writing to shared files fails at Drive.
import { describe, expect, it } from "vitest";
import { createFakeSharedDrive } from "../support/shared-drive";
import { makeTeam, T0 } from "../support/team-keys";
import { createWorkspaceFolder, shareWithMember, removeMember } from "@/lib/shared/folder";

describe("DB-83 removal revokes Drive access", () => {
  it("after removal the member has no role on the folder or view file and writes fail", async () => {
    let t = T0;
    const drive = createFakeSharedDrive({ nowMs: () => (t += 1) });
    const team = await makeTeam();
    const ws = await createWorkspaceFolder(drive.as("o@x.example"), { name: "w", ownerDevice: team.keys.owner });
    await shareWithMember(drive.as("o@x.example"), { folderId: ws.folderId, viewFileId: ws.viewFileId, email: "m@x.example", role: "member" });
    expect(drive.roleOf(ws.folderId, "m@x.example")).toBe("writer");
    await removeMember(drive.as("o@x.example"), { folderId: ws.folderId, viewFileId: ws.viewFileId, email: "m@x.example" });
    expect(drive.roleOf(ws.folderId, "m@x.example")).toBeNull();
    expect(drive.roleOf(ws.viewFileId, "m@x.example")).toBeNull();
    await expect(drive.as("m@x.example").updateFile(ws.logFileId, "[]")).rejects.toMatchObject({ status: 404 });
  });
});
