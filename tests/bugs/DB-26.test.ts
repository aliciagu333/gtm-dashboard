// DB-26 (home BP-33, re-scoped by D662): the current workspace is the opened Drive folder plus a valid
// role certificate for the signed-in user, never a value from the URL.
import { describe, expect, it } from "vitest";
import { resolveCurrentWorkspace } from "@/lib/agency/workspaces";

describe("DB-26 the URL never picks the workspace", () => {
  it("a URL naming another workspace is ignored; a folder without a certificate for this user is refused", () => {
    const certs = { "ws-acme": { role: "admin", valid: true }, "ws-bright": { role: "member", valid: false } };
    expect(resolveCurrentWorkspace({ urlWorkspace: "ws-bright", openedFolderWorkspace: "ws-acme", certificates: certs })).toEqual({ ok: true, ws: "ws-acme", role: "admin" });
    expect(resolveCurrentWorkspace({ urlWorkspace: "ws-acme", openedFolderWorkspace: "ws-bright", certificates: certs })).toMatchObject({ ok: false });
    expect(resolveCurrentWorkspace({ urlWorkspace: "ws-acme", openedFolderWorkspace: null, certificates: certs })).toMatchObject({ ok: false });
  });
});
