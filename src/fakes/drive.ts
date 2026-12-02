/**
 * Fake Google Drive API appDataFolder round trip (encrypted backups in the
 * founder's own Drive). Reproduces tests/contracts/recorded/drive.json (CC-36).
 */
export interface FakeRequest {
  op?: string;
  name?: string;
  parents?: string[];
  fileId?: string;
  scenario?: string;
  [k: string]: unknown;
}

export function handle(request: FakeRequest): unknown {
  switch (request.op) {
    case "files.create":
      if (request.scenario === "quota") {
        return {
          error: {
            code: 403,
            message: "The user's Drive storage quota has been exceeded.",
            errors: [{ reason: "storageQuotaExceeded", domain: "global" }],
          },
        };
      }
      return {
        id: "drv_1",
        name: request.name ?? "backup-0001.enc",
        mimeType: "application/octet-stream",
        parents: request.parents ?? ["appDataFolder"],
      };
    case "files.list":
      return {
        files: [{ id: "drv_1", name: "backup-0001.enc", mimeType: "application/octet-stream" }],
        incompleteSearch: false,
      };
    case "files.get":
      return { fileId: request.fileId ?? "drv_1", data: "<bytes>" };
    default:
      return { error: { code: 400, message: "unknown op", errors: [{ reason: "badRequest", domain: "global" }] } };
  }
}
