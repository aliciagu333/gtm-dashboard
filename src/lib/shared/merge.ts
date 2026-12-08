/**
 * Shared workspaces: signed operations and the merge every device runs (BP-32, D651, D654, D656).
 *
 * Each device appends signed operations to its own log file in the workspace's Drive folder. Every
 * device merges every log with the same fixed rules, so the result does not depend on who merges or in
 * what order (step 2 (a)):
 *   1. Role certificates count only when signed by the Owner device key that members pinned on joining;
 *      anything else is a security event (certificate_not_signed_by_owner).
 *   2. Every op must be signed by a device that a certificate lists for that same user; a bad signature
 *      or an uncertified device is a security event.
 *   3. Ops are sorted by hybrid clock and applied in that order. The certificate in force at an op's
 *      time gives the actor's role: a removed member's later ops are "revoked", a demoted member's are
 *      "role_changed" (DB-07, SEC-42).
 *   4. Strict schema per op type (SEC-09): an unknown type, a missing field or any extra field (role,
 *      workspace_id, approved ...) refuses the whole op.
 *   5. The permissions map (the same one the screen reads) decides; a refused write is a security event,
 *      because an honest device never writes one (GC-A1). Send approval is never delegable.
 *   6. Field-level last-writer-wins; suppression is a union that never shrinks; an approval binds to a
 *      content hash, so an approval of an older version is "stale_version" (UI-51).
 * Signatures use the browser's own Web Crypto Ed25519: no library, no server, no cost (R37).
 */
import { decideCell, rowForOp, type Role } from "@/lib/permissions/map";

export interface DeviceKey {
  deviceId: string;
  /** Raw Ed25519 public key, base64url. */
  publicKey: string;
  /** Short fingerprint both people compare when a member pins the Owner key. */
  fingerprint: string;
  privateKey: CryptoKey;
}

export interface CertMember {
  userId: string;
  role: Role;
  deviceId: string;
  publicKey: string;
  flags: string[];
}
export interface CertBody {
  seq: number;
  issuedAtMs: number;
  members: CertMember[];
  delegations: Array<{ userId: string; power: string }>;
}
export interface Certificates {
  body: CertBody;
  signer: string;
  sig: string;
}

export interface OpTarget {
  kind: string;
  id: string;
}
export interface UnsignedOp {
  type: string;
  actorUserId: string;
  deviceId: string;
  /** Hybrid logical clock: 15-digit wall ms, ":", counter, ":", device id. */
  hlc: string;
  target: OpTarget;
  payload: Record<string, unknown>;
}
export interface SignedOp extends UnsignedOp {
  sig: string;
}

export type RejectReason = "schema" | "revoked" | "role_changed" | "stale_version" | "forbidden" | "signature" | "uncertified" | "compliance_pending";
export interface SecurityEvent {
  kind: "certificate_not_signed_by_owner" | "bad_signature" | "uncertified_device" | "forbidden_op" | "revoked_device_wrote";
  deviceId?: string;
  actorUserId?: string;
  opType?: string;
}
export interface AuditEntry {
  action: string;
  actor: string;
  target: string;
  hlc: string;
  delegated?: boolean;
}
export interface MergeState {
  /** Account (or item) id -> owning user id. */
  owners: Record<string, string>;
  /** Suppression hashes, sorted; a union that never shrinks. */
  suppression: string[];
  /** "kind:id" -> field -> value (last writer wins by hybrid clock). */
  fields: Record<string, Record<string, unknown>>;
  /** Item id -> latest content hash. */
  contentHashes: Record<string, string>;
  /** Item id -> approved content hash. */
  approvals: Record<string, string>;
  /** BP-33: item id -> content hash the compliance reviewer marked "Claims OK" (an edit voids it). */
  claimsOk: Record<string, string>;
  /** BP-33: user id -> member flags the Owner set or removed after the certificate (D117). */
  flagChanges: Record<string, Record<string, boolean>>;
  audit: AuditEntry[];
}
export interface MergeContext {
  pinnedOwnerKey: string;
  certificates: Certificates[];
  initialState?: { owners?: Record<string, string>; parents?: Record<string, string>; suppression?: string[]; complianceRequired?: boolean };
}
export interface MergeResult {
  state: MergeState;
  accepted: SignedOp[];
  rejected: Array<{ op: SignedOp; reason: RejectReason }>;
  securityEvents: SecurityEvent[];
}

/* ---------------------------------------------------------------- encoding helpers */

const enc = new TextEncoder();
const subtle = () => globalThis.crypto.subtle;

function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const hex = (u: ArrayBuffer) => [...new Uint8Array(u)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Stable JSON: object keys sorted, so every device signs and checks the same bytes. */
export function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(",")}}`;
}

const keyCache = new Map<string, Promise<CryptoKey | null>>();
function importPublic(publicKey: string): Promise<CryptoKey | null> {
  let p = keyCache.get(publicKey);
  if (!p) {
    p = subtle()
      .importKey("raw", fromB64url(publicKey), { name: "Ed25519" }, false, ["verify"])
      .catch(() => null);
    keyCache.set(publicKey, p);
  }
  return p;
}
async function verify(publicKey: string, sig: string, data: string): Promise<boolean> {
  const k = await importPublic(publicKey);
  if (!k) return false;
  try {
    return await subtle().verify({ name: "Ed25519" }, k, fromB64url(sig), enc.encode(data));
  } catch {
    return false;
  }
}

/* ---------------------------------------------------------------- keys, certificates, ops */

export async function createDeviceKey(): Promise<DeviceKey> {
  const kp = (await subtle().generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const raw = await subtle().exportKey("raw", kp.publicKey);
  const digest = await subtle().digest("SHA-256", raw);
  const h = hex(digest);
  return {
    deviceId: `d-${h.slice(0, 16)}`,
    publicKey: b64url(raw),
    fingerprint: h.slice(0, 20).toUpperCase().match(/.{4}/g)!.join(" "),
    privateKey: kp.privateKey,
  };
}

async function sign(key: DeviceKey, data: string): Promise<string> {
  return b64url(await subtle().sign({ name: "Ed25519" }, key.privateKey, enc.encode(data)));
}

/** The Owner signs the whole member list (roles, devices, flags) and the delegations, as one numbered certificate set. */
export async function issueCertificates(ownerKey: DeviceKey, body: CertBody): Promise<Certificates> {
  return { body, signer: ownerKey.publicKey, sig: await sign(ownerKey, canonical(body)) };
}

const OP_KEYS = ["type", "actorUserId", "deviceId", "hlc", "target", "payload"] as const;
const unsignedOf = (op: UnsignedOp): UnsignedOp => ({ type: op.type, actorUserId: op.actorUserId, deviceId: op.deviceId, hlc: op.hlc, target: op.target, payload: op.payload });

export async function signOp(key: DeviceKey, op: UnsignedOp): Promise<SignedOp> {
  return { ...unsignedOf(op), sig: await sign(key, canonical(unsignedOf(op))) };
}

/** The wall-clock part of a hybrid clock, in ms. */
export function hlcTime(hlc: string): number {
  return Number(hlc.split(":")[0]);
}

/* ---------------------------------------------------------------- strict op schemas (SEC-09) */

type FieldSpec = "string" | "string?" | "number" | "boolean" | "object?";
const NOTE: Record<string, FieldSpec> = { note: "string?" };
const HASH: Record<string, FieldSpec> = { contentHash: "string" };
const ACCOUNT_FIELDS = new Set(["notes", "tier", "stage", "next_step", "snoozed_until"]);

const SCHEMAS: Record<string, { fields: Record<string, FieldSpec>; example: Record<string, unknown> }> = {
  "sequence.approve": { fields: HASH, example: { contentHash: "h-example" } },
  "reply.approve": { fields: HASH, example: { contentHash: "h-example" } },
  "bulk.approve": { fields: HASH, example: { contentHash: "h-example" } },
  "send.mark_sent": { fields: { stepId: "string?", ...NOTE }, example: {} },
  "draft.edit": { fields: { body: "string", contentHash: "string" }, example: { body: "Hi Dana, a quick idea.", contentHash: "h-example" } },
  "account.update": { fields: { field: "string", value: "string" }, example: { field: "notes", value: "Example note" } },
  "account.assign_owner": { fields: { toUserId: "string" }, example: { toUserId: "u-admin" } },
  "pipeline.reassign": { fields: { toUserId: "string" }, example: { toUserId: "u-admin" } },
  "suppression.add": { fields: { reason: "string?" }, example: { reason: "do_not_contact" } },
  "suppression.remove": { fields: {}, example: {} },
  "lesson.keep": { fields: { decision: "string?" }, example: { decision: "keep" } },
  "segment.edit": { fields: { name: "string?", criteria: "object?" }, example: { name: "Support leaders" } },
  "kit.coaching_note": { fields: { note: "string" }, example: { note: "Pause after the price." } },
  "member.role": { fields: { userId: "string", role: "string" }, example: { userId: "u-member", role: "member" } },
  "member.sharing_level": { fields: { level: "string" }, example: { level: "subject_only" } },
  "workspace.redaction": { fields: { on: "boolean" }, example: { on: true } },
  "cap.lower": { fields: { cap: "number" }, example: { cap: 20 } },
  "cap.raise": { fields: { cap: "number" }, example: { cap: 40 } },
  // BP-33 compliance review (D117, D662): never approves a send; binds to the content hash it checked.
  "compliance.claims_ok": { fields: { contentHash: "string", ...NOTE }, example: { contentHash: "h-example", note: "Claims match sources" } },
  "compliance.needs_change": { fields: { contentHash: "string", ...NOTE }, example: { contentHash: "h-example", note: "Source is two years old" } },
  "member.set_flag": { fields: { flag: "string", on: "boolean" }, example: { flag: "compliance_reviewer", on: true } },
  "workspace.require_compliance": { fields: { on: "boolean" }, example: { on: true } },
};
const MEMBER_FLAGS = new Set(["compliance_reviewer"]);
const GENERIC = { fields: NOTE, example: {} as Record<string, unknown> };
const schemaFor = (type: string) => SCHEMAS[type] ?? (rowForOp(type) ? GENERIC : null);

/** A payload that passes the op type's schema; tests and the screen start from it. */
export function examplePayload(type: string): Record<string, unknown> {
  return { ...(schemaFor(type)?.example ?? {}) };
}

function validShape(op: SignedOp): boolean {
  if (!op || typeof op !== "object") return false;
  const keys = Object.keys(op).sort();
  if (keys.join(",") !== [...OP_KEYS, "sig"].sort().join(",")) return false;
  for (const k of ["type", "actorUserId", "deviceId", "hlc", "sig"] as const) if (typeof op[k] !== "string") return false;
  if (!/^\d{15}:\d+:[\w-]+$/.test(op.hlc)) return false;
  const t = op.target as unknown as Record<string, unknown>;
  if (!t || typeof t !== "object" || Object.keys(t).sort().join(",") !== "id,kind" || typeof t.id !== "string" || typeof t.kind !== "string") return false;
  return !!op.payload && typeof op.payload === "object" && !Array.isArray(op.payload);
}

function validPayload(op: SignedOp): boolean {
  const s = schemaFor(op.type);
  if (!s) return false;
  const p = op.payload;
  for (const k of Object.keys(p)) if (!(k in s.fields)) return false;
  for (const [k, spec] of Object.entries(s.fields)) {
    const v = p[k];
    const optional = spec.endsWith("?");
    if (v === undefined) {
      if (!optional) return false;
      continue;
    }
    const base = spec.replace("?", "");
    if (base === "object" ? typeof v !== "object" || v === null || Array.isArray(v) : typeof v !== base) return false;
  }
  if (op.type === "account.update" && !ACCOUNT_FIELDS.has(p.field as string)) return false;
  if (op.type === "member.sharing_level" && !["private", "subject_only", "shared"].includes(p.level as string)) return false;
  if (op.type === "member.role" && !["admin", "member", "viewer"].includes(p.role as string)) return false;
  if (op.type === "member.set_flag" && !MEMBER_FLAGS.has(p.flag as string)) return false;
  return true;
}

/* ---------------------------------------------------------------- merge */

const verifiedOps = new WeakMap<object, boolean>();
const verifiedCerts = new WeakMap<object, boolean>();

async function inBatches<T>(items: T[], size: number, fn: (x: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
}

export async function mergeOps(ctx: MergeContext, ops: SignedOp[]): Promise<MergeResult> {
  const securityEvents: SecurityEvent[] = [];
  const rejected: MergeResult["rejected"] = [];

  // 1. Certificates: only the pinned Owner key counts.
  const certs: CertBody[] = [];
  for (const c of ctx.certificates) {
    let ok = verifiedCerts.get(c);
    if (ok === undefined) {
      ok = c?.signer === ctx.pinnedOwnerKey && !!c.body && (await verify(c.signer, c.sig, canonical(c.body)));
      verifiedCerts.set(c, ok);
    }
    if (ok) certs.push(c.body);
    else securityEvents.push({ kind: "certificate_not_signed_by_owner" });
  }
  certs.sort((a, b) => a.seq - b.seq || a.issuedAtMs - b.issuedAtMs);

  // Every device any valid certificate ever listed, with the user it belongs to.
  const devices = new Map<string, CertMember>();
  for (const c of certs) for (const m of c.members) if (!devices.has(m.deviceId)) devices.set(m.deviceId, m);

  // 2. Signatures, checked in parallel batches (step 2 (e): 50,000 ops in under 5 s).
  const signedOk = new Map<SignedOp, boolean>();
  const toCheck: SignedOp[] = [];
  for (const op of ops) {
    if (!validShape(op)) {
      rejected.push({ op, reason: "schema" });
      continue;
    }
    const dev = devices.get(op.deviceId);
    if (!dev || dev.userId !== op.actorUserId) {
      rejected.push({ op, reason: "uncertified" });
      securityEvents.push({ kind: "uncertified_device", deviceId: op.deviceId, actorUserId: op.actorUserId, opType: op.type });
      continue;
    }
    const cached = verifiedOps.get(op);
    if (cached !== undefined) signedOk.set(op, cached);
    else toCheck.push(op);
  }
  await inBatches(toCheck, 4096, async (op) => {
    const ok = await verify(devices.get(op.deviceId)!.publicKey, op.sig, canonical(unsignedOf(op)));
    verifiedOps.set(op, ok);
    signedOk.set(op, ok);
  });
  const live: SignedOp[] = [];
  for (const [op, ok] of signedOk) {
    if (ok) live.push(op);
    else {
      rejected.push({ op, reason: "signature" });
      securityEvents.push({ kind: "bad_signature", deviceId: op.deviceId, actorUserId: op.actorUserId, opType: op.type });
    }
  }

  // 3. One order for everyone: hybrid clock, then signature.
  live.sort((a, b) => (a.hlc < b.hlc ? -1 : a.hlc > b.hlc ? 1 : a.sig < b.sig ? -1 : a.sig > b.sig ? 1 : 0));

  const parents = ctx.initialState?.parents ?? {};
  const state: MergeState = {
    owners: { ...(ctx.initialState?.owners ?? {}) },
    suppression: [],
    fields: {},
    contentHashes: {},
    approvals: {},
    claimsOk: {},
    flagChanges: {},
    audit: [],
  };
  let complianceRequired = ctx.initialState?.complianceRequired === true;
  const suppression = new Set(ctx.initialState?.suppression ?? []);
  const accepted: SignedOp[] = [];
  const ownerOf = (id: string): string | undefined => state.owners[id] ?? (parents[id] ? state.owners[parents[id]] : undefined);

  for (const op of live) {
    const t = hlcTime(op.hlc);
    // The certificate set in force at the op's time (the first one if the op predates them all).
    let cert = certs[0];
    for (const c of certs) if (c.issuedAtMs <= t) cert = c;
    const me = cert?.members.find((m) => m.userId === op.actorUserId && m.deviceId === op.deviceId);
    if (!cert || !me) {
      rejected.push({ op, reason: "revoked" });
      securityEvents.push({ kind: "revoked_device_wrote", deviceId: op.deviceId, actorUserId: op.actorUserId, opType: op.type });
      continue;
    }
    if (!validPayload(op)) {
      rejected.push({ op, reason: "schema" });
      continue;
    }
    const row = rowForOp(op.type);
    const known = ownerOf(op.target.id);
    const creates = known === undefined && (op.type === "draft.edit" || op.type === "account.update");
    const owned = known === op.actorUserId || creates;
    const delegations = cert.delegations.filter((d) => d.userId === op.actorUserId).map((d) => d.power);
    const flagSet = new Set(me.flags);
    for (const [f, on] of Object.entries(state.flagChanges[op.actorUserId] ?? {})) (on ? flagSet.add(f) : flagSet.delete(f));
    const decision = row ? decideCell(row, me.role, { owned, delegations, flags: [...flagSet] }) : { ok: false };
    if (!decision.ok) {
      const firstRole = certs.flatMap((c) => c.members).find((m) => m.userId === op.actorUserId)?.role;
      rejected.push({ op, reason: firstRole && firstRole !== me.role ? "role_changed" : "forbidden" });
      securityEvents.push({ kind: "forbidden_op", deviceId: op.deviceId, actorUserId: op.actorUserId, opType: op.type });
      continue;
    }
    // Approvals bind to the content they approved (UI-51).
    if (op.type === "sequence.approve" || op.type === "reply.approve" || op.type === "bulk.approve") {
      const current = state.contentHashes[op.target.id];
      if (current !== undefined && current !== op.payload.contentHash) {
        rejected.push({ op, reason: "stale_version" });
        continue;
      }
      // BP-33 (F-S8-09, D662): with compliance review on, approval waits for "Claims OK" on this exact text.
      if (complianceRequired && state.claimsOk[op.target.id] !== op.payload.contentHash) {
        rejected.push({ op, reason: "compliance_pending" });
        continue;
      }
      state.approvals[op.target.id] = op.payload.contentHash as string;
    }
    if (op.type === "compliance.claims_ok" || op.type === "compliance.needs_change") {
      const current = state.contentHashes[op.target.id];
      if (current !== undefined && current !== op.payload.contentHash) {
        rejected.push({ op, reason: "stale_version" });
        continue;
      }
    }
    if (op.type === "workspace.require_compliance") complianceRequired = op.payload.on === true;
    apply(state, suppression, op, creates);
    accepted.push(op);
    state.audit.push({
      action: op.type,
      actor: op.actorUserId,
      target: `${op.target.kind}:${op.target.id}`,
      hlc: op.hlc,
      ...((decision as { delegated?: boolean }).delegated ? { delegated: true } : {}),
    });
  }
  state.suppression = [...suppression].sort();
  // Accepted keeps the callers' own op objects, in merge order.
  return { state, accepted, rejected, securityEvents };
}

function apply(state: MergeState, suppression: Set<string>, op: SignedOp, creates: boolean) {
  const key = `${op.target.kind}:${op.target.id}`;
  if (creates) state.owners[op.target.id] = op.actorUserId;
  switch (op.type) {
    case "account.update":
      (state.fields[key] ??= {})[op.payload.field as string] = op.payload.value;
      break;
    case "account.assign_owner":
    case "pipeline.reassign":
      state.owners[op.target.id] = op.payload.toUserId as string;
      break;
    case "draft.edit":
      state.contentHashes[op.target.id] = op.payload.contentHash as string;
      // An edit by anyone means the old approval (and any "Claims OK") no longer covers the text.
      delete state.approvals[op.target.id];
      delete state.claimsOk[op.target.id];
      break;
    case "compliance.claims_ok":
      state.claimsOk[op.target.id] = op.payload.contentHash as string;
      break;
    case "compliance.needs_change":
      delete state.claimsOk[op.target.id];
      break;
    case "member.set_flag":
      (state.flagChanges[op.target.id] ??= {})[op.payload.flag as string] = op.payload.on === true;
      break;
    case "suppression.add":
      suppression.add(op.target.id);
      break;
    // suppression.remove is refused for every role by the map, so it never reaches here.
    default:
      break;
  }
}
