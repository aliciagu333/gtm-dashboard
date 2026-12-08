/**
 * Real Google Drive appDataFolder transport (client-only, non-sensitive drive.appdata scope).
 * Used in normal use; tests use the in-browser fake. All calls go to the allowlisted
 * www.googleapis.com host with the in-memory token.
 */
import type { DriveTransport } from "./drive";
import type { GoogleToken } from "../auth/token";

const DRIVE = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";

export function googleDriveTransport(getToken: () => GoogleToken | null): DriveTransport {
  return async (req: Record<string, unknown>) => {
    const t = getToken();
    if (!t) return { error: { code: 401, message: "no token" } };
    const auth = { Authorization: `Bearer ${t.accessToken}` };

    if (req.op === "files.create") {
      const meta = {
        name: req.name,
        parents: (req.parents as string[]) ?? ["appDataFolder"],
        ...(req.appProperties ? { appProperties: req.appProperties } : {}),
      };
      const form = new FormData();
      form.append("metadata", new Blob([JSON.stringify(meta)], { type: "application/json" }));
      form.append("file", new Blob([req.bytes as unknown as BlobPart]));
      const r = await fetch(`${UPLOAD}/files?uploadType=multipart&fields=id,name,appProperties`, { method: "POST", headers: auth, body: form });
      return r.ok ? await r.json() : await r.json().catch(() => ({ error: { code: r.status } }));
    }
    if (req.op === "files.update") {
      // BP-23: replace a small keep file's content (media upload, metadata unchanged).
      const r = await fetch(`${UPLOAD}/files/${req.fileId}?uploadType=media&fields=id`, { method: "PATCH", headers: auth, body: new Blob([req.bytes as unknown as BlobPart]) });
      return r.ok ? await r.json() : await r.json().catch(() => ({ error: { code: r.status } }));
    }
    if (req.op === "files.get") {
      const r = await fetch(`${DRIVE}/files/${req.fileId}?alt=media`, { headers: auth });
      return r.ok ? { data: new Uint8Array(await r.arrayBuffer()) } : await r.json().catch(() => ({ error: { code: r.status } }));
    }
    if (req.op === "files.list") {
      const q = typeof req.q === "string" ? `&q=${encodeURIComponent(req.q)}` : "";
      const r = await fetch(`${DRIVE}/files?spaces=appDataFolder&pageSize=1000&fields=files(id,name,appProperties)${q}`, { headers: auth });
      return r.ok ? await r.json() : await r.json().catch(() => ({ error: { code: r.status } }));
    }
    if (req.op === "files.delete") {
      const r = await fetch(`${DRIVE}/files/${req.fileId}`, { method: "DELETE", headers: auth });
      return r.ok ? {} : await r.json().catch(() => ({ error: { code: r.status } }));
    }
    return { error: { code: 400, message: "unknown op" } };
  };
}
