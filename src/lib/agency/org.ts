/**
 * The agency and its client workspaces on Drive (BP-33, D661). The agency is one small shared
 * folder holding only its roster, invoice settings, invoices, the clients' needs-attention counts
 * and the shared do-not-contact hashes. Each client is its own folder (and its own on-device
 * database): nothing of one client is ever written to another client's folder or to the agency's,
 * except counts and bare suppression hashes.
 */
import type { DeviceKey } from "@/lib/shared/merge";
import { createWorkspaceFolder, type SharedDrive } from "@/lib/shared/folder";

export const ROSTER_FILE = "roster.json";
export const INVOICE_SETTINGS_FILE = "invoice-settings.json";
export const SUPPRESSION_HASHES_FILE = "suppression-hashes.json";
export const CLIENT_FILE = "client.json";
const ATTENTION_PREFIX = "attention-";

export interface Agency {
  folderId: string;
  name: string;
}

export interface AttentionCounts {
  approvalsWaiting: number;
  replies: number;
  risks: number;
}
export interface AttentionRow extends AttentionCounts {
  clientId: string;
  clientName: string;
  state: "waiting" | "active";
  label: string;
}

const HASH = /^[0-9a-f]{64}$/;
const count = (n: unknown) => (typeof n === "number" && Number.isInteger(n) && n >= 0 ? n : 0);

async function readJson<T>(drive: SharedDrive, id: string, fallback: T): Promise<T> {
  try {
    return JSON.parse((await drive.getFile(id)).content) as T;
  } catch {
    return fallback;
  }
}

export async function createAgency(drive: SharedDrive, o: { name: string; ownerDevice: DeviceKey }): Promise<Agency> {
  const name = o.name.trim().slice(0, 80) || "Agency";
  const { folderId } = await createWorkspaceFolder(drive, { name: `GTM agency: ${name}`, ownerDevice: o.ownerDevice });
  await drive.createFile({ name: ROSTER_FILE, parent: folderId, content: JSON.stringify({ v: 1, name, clients: [] }) });
  await drive.createFile({ name: INVOICE_SETTINGS_FILE, parent: folderId, content: JSON.stringify({ v: 1, feeLines: [] }) });
  await drive.createFile({ name: SUPPRESSION_HASHES_FILE, parent: folderId, content: JSON.stringify({ v: 1, hashes: [] }) });
  return { folderId, name };
}

const clientId = (name: string, n: number) =>
  `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "client"}${n > 1 ? `-${n}` : ""}`;

export const waitingLabel = (founderEmail: string) => `waiting for ${founderEmail}`;

/**
 * A client workspace: its own folder, shared with the client founder (who joins as the pending
 * Owner on their own device), and one counts-only attention file in the agency folder.
 */
export async function createClientWorkspace(
  drive: SharedDrive,
  o: { agency: Agency; clientName: string; founderEmail: string; nowMs: number },
): Promise<{ folderId: string; attentionFileId: string; clientId: string }> {
  const founder = o.founderEmail.trim().toLowerCase();
  const name = o.clientName.trim().slice(0, 80);
  const files = await drive.listChildren(o.agency.folderId);
  const roster = files.find((f) => f.name === ROSTER_FILE);
  const r = roster ? await readJson(drive, roster.id, { v: 1, clients: [] as unknown[] }) : { v: 1, clients: [] as unknown[] };
  const taken = new Set((r.clients as Array<{ clientId: string }>).map((c) => c.clientId));
  let n = 1;
  while (taken.has(clientId(name, n))) n++;
  const id = clientId(name, n);

  const folder = await drive.createFolder(`GTM client: ${name}`);
  const attention = await drive.createFile({
    name: `${ATTENTION_PREFIX}${id}.json`,
    parent: o.agency.folderId,
    content: JSON.stringify({ clientId: id, clientName: name, state: "waiting", label: waitingLabel(founder), approvalsWaiting: 0, replies: 0, risks: 0 }),
  });
  await drive.createFile({
    name: CLIENT_FILE,
    parent: folder.id,
    content: JSON.stringify({ v: 1, clientId: id, clientName: name, agencyFolderId: o.agency.folderId, attentionFileId: attention.id, createdAtMs: o.nowMs }),
  });
  // The founder gets their own folder through Drive's share step, like any teammate (BP-32).
  await drive.createPermission(folder.id, { email: founder, role: "writer", sendNotificationEmail: true });
  const entry = { clientId: id, clientName: name, folderId: folder.id, founderEmail: founder, attentionFileId: attention.id };
  if (roster) await drive.updateFile(roster.id, JSON.stringify({ ...r, clients: [...(r.clients as unknown[]), entry] }));
  return { folderId: folder.id, attentionFileId: attention.id, clientId: id };
}

/** A client's device writes its own counts (never content) to its attention file. */
export async function writeAttention(drive: SharedDrive, o: { folderId: string; counts: AttentionCounts; state?: "waiting" | "active" }): Promise<void> {
  const files = await drive.listChildren(o.folderId);
  const meta = files.find((f) => f.name === CLIENT_FILE);
  if (!meta) throw new Error("This folder is not a client workspace.");
  const c = await readJson<{ attentionFileId?: string }>(drive, meta.id, {});
  if (!c.attentionFileId) throw new Error("This client workspace has no attention file.");
  const cur = await readJson<Partial<AttentionRow>>(drive, c.attentionFileId, {});
  const state = o.state ?? (cur.state === "active" ? "active" : "waiting");
  const next: AttentionRow = {
    clientId: String(cur.clientId ?? ""),
    clientName: String(cur.clientName ?? ""),
    state,
    label: state === "active" ? "active" : String(cur.label ?? "waiting"),
    approvalsWaiting: count(o.counts.approvalsWaiting),
    replies: count(o.counts.replies),
    risks: count(o.counts.risks),
  };
  await drive.updateFile(c.attentionFileId, JSON.stringify(next));
}

/** The cross-client list: one Drive listing of the agency folder, then the small counts files. */
export async function loadAttention(drive: SharedDrive, o: { agencyFolderId: string }): Promise<AttentionRow[]> {
  const files = (await drive.listChildren(o.agencyFolderId)).filter((f) => f.name.startsWith(ATTENTION_PREFIX) && f.name.endsWith(".json"));
  const rows: AttentionRow[] = [];
  for (const f of files) {
    const x = await readJson<Partial<AttentionRow>>(drive, f.id, {});
    if (typeof x.clientId !== "string" || typeof x.clientName !== "string") continue;
    const state = x.state === "active" ? "active" : "waiting";
    rows.push({
      clientId: x.clientId,
      clientName: x.clientName,
      state,
      label: typeof x.label === "string" ? x.label : state,
      approvalsWaiting: count(x.approvalsWaiting),
      replies: count(x.replies),
      risks: count(x.risks),
    });
  }
  return rows.sort((a, b) => a.clientName.localeCompare(b.clientName));
}

/** The only thing shared across clients: bare do-not-contact hashes (64 hex), never addresses. */
export async function sharedSuppressionHashes(drive: SharedDrive, o: { agencyFolderId: string }): Promise<string[]> {
  const f = (await drive.listChildren(o.agencyFolderId)).find((x) => x.name === SUPPRESSION_HASHES_FILE);
  if (!f) return [];
  const j = await readJson<{ hashes?: unknown[] }>(drive, f.id, {});
  return [...new Set((j.hashes ?? []).filter((h): h is string => typeof h === "string" && HASH.test(h)))].sort();
}

export async function addSharedSuppressionHashes(drive: SharedDrive, o: { agencyFolderId: string; hashes: string[] }): Promise<number> {
  const f = (await drive.listChildren(o.agencyFolderId)).find((x) => x.name === SUPPRESSION_HASHES_FILE);
  if (!f) return 0;
  const cur = await sharedSuppressionHashes(drive, o);
  const add = o.hashes.filter((h) => HASH.test(h) && !cur.includes(h));
  if (add.length) await drive.updateFile(f.id, JSON.stringify({ v: 1, hashes: [...cur, ...add].sort() }));
  return add.length;
}
