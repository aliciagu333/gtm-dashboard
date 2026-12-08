/**
 * Consented call recordings at $0 (BP-30, F-S6-10, D631, Tier 1). Recording is off by default; every
 * upload needs a per-meeting consent row. The app never joins a call and never transcribes audio
 * (that needs a paid service, R37): a recording file stays on this device as a private attachment.
 * A transcript file from the founder's meeting tool is read only through BP-03c's quarantined
 * extractor (GC-G2), which keeps only the prospect's and the founder's own statements, and then
 * only fills BP-17's outcome prefill fields, all under BP-03d's estimate and cap. Raw transcript
 * text lives in a private file only: never in a table, never in a backup.
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";
import { reserve, settle, release } from "@/lib/cost/reservation";
import { worstCaseCallUsd } from "@/lib/cost/estimate";
import { estimateQxUsd } from "@/lib/compliance/qx";
import { modelForTier } from "@/lib/ai/registry";
import { deleteFiles, sweepOrphanFiles, type PrivateFiles } from "./private-files";

export const TRANSCRIPT_MAX_BYTES = 2 * 1024 * 1024;
export const TRANSCRIPT_MAX_CHARS = 200_000;
export const MEDIA_MAX_BYTES = 500 * 1024 * 1024;
export const MEDIA_NOTICE = "Kept on this device only. Audio and video are not turned into text, because that needs a paid service.";
export const RECORDING_OFF_MESSAGE = "Recording is off. Turn it on in Settings first.";
export const NO_CONSENT_MESSAGE = "Confirm that everyone on the call agreed to recording first.";

const TRANSCRIPT_EXT = /\.(txt|vtt|srt|md)$/i;
const MEDIA_EXT = /\.(m4a|mp3|mp4|wav|webm|mov|ogg|oga|aac|flac)$/i;

/** The agent calls this module makes; the host passes BP-03c's quarantine and BP-17's prefill agent. */
export interface MeetingAgents {
  call(agent: "qx" | "outcome_prefill" | "rehearsal_buyer" | "rehearsal_feedback", input: unknown): Promise<unknown>;
}
export interface UploadDeps {
  files: PrivateFiles;
  storage: { status: "ok" | "low" | "unknown" | string };
  agents: MeetingAgents;
  zone?: string;
}
export type UploadCode = "recording_off" | "no_consent" | "storage" | "too_large" | "unsupported" | "needs_estimate" | "over_cap" | "not_found" | "couldnt_read" | "forbidden";
export interface UploadResult {
  ok: boolean;
  code?: UploadCode;
  message?: string;
  kind?: "transcript" | "media";
  prefill?: Prefill;
  notice?: string;
  estimate?: { usd: number };
}

const QUAL_KEYS = ["problem_with_cost", "budget_range", "timeline", "second_stakeholder", "dated_next_step"] as const;
export interface Prefill {
  qualification: Record<(typeof QUAL_KEYS)[number], "known" | "unknown">;
  next_step: string | null;
}

export async function setRecordingEnabled(db: Db, ctx: ActionContext, a: { on: boolean }): Promise<ActionResult<{ on: boolean }>> {
  return runAction(db, ctx, {
    name: "recording.setting",
    idempotencyId: `recording.setting:${ctx.ws}:${a.on}:${globalThis.crypto.randomUUID()}`,
    input: a.on,
    subject: ctx.ws,
    run: async (tx) => {
      await tx.query("update workspaces set recording_enabled = $2 where id = $1", [ctx.ws, a.on === true]);
      return { on: a.on === true };
    },
  });
}

export async function recordingEnabled(db: Pick<Db, "query">, ws: string): Promise<boolean> {
  return (await db.query<{ on: boolean }>("select recording_enabled as on from workspaces where id = $1", [ws])).rows[0]?.on === true;
}

async function meetingOf(db: Pick<Db, "query">, ws: string, meetingId: string) {
  return (await db.query<{ id: string }>("select id from meetings where workspace_id = $1 and id::text = $2", [ws, meetingId])).rows[0] ?? null;
}

export async function confirmConsent(db: Db, ctx: ActionContext, a: { meetingId: string; scriptVersion: number; nowMs: number }): Promise<ActionResult<{ consentId: string }>> {
  if (!(await recordingEnabled(db, ctx.ws))) return { ok: false, code: "invalid", message: RECORDING_OFF_MESSAGE };
  if (!(await meetingOf(db, ctx.ws, a.meetingId))) return { ok: false, code: "invalid", message: "That meeting was not found." };
  return runAction(db, ctx, {
    name: "recording.consent",
    idempotencyId: `recording.consent:${a.meetingId}:${a.scriptVersion}`,
    input: { scriptVersion: a.scriptVersion },
    subject: a.meetingId,
    validate: (v) => (Number.isInteger((v as { scriptVersion: number }).scriptVersion) && (v as { scriptVersion: number }).scriptVersion >= 1 ? true : "The consent script version is missing."),
    run: async (tx) => {
      const r = await tx.query<{ id: string }>(
        `insert into call_consents (workspace_id, meeting_id, confirmed_at, script_version) values ($1, $2, to_timestamp($3 / 1000.0), $4)
         on conflict (meeting_id) do update set confirmed_at = excluded.confirmed_at, script_version = excluded.script_version returning id`,
        [ctx.ws, a.meetingId, a.nowMs, a.scriptVersion],
      );
      return { consentId: r.rows[0].id };
    },
  });
}

export async function consentFor(db: Pick<Db, "query">, ws: string, meetingId: string): Promise<string | null> {
  return (await db.query<{ id: string }>("select id from call_consents where workspace_id = $1 and meeting_id::text = $2", [ws, meetingId])).rows[0]?.id ?? null;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = await globalThis.crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function kindOf(file: { name: string; type: string }): "transcript" | "media" | null {
  if (TRANSCRIPT_EXT.test(file.name)) return "transcript";
  if (MEDIA_EXT.test(file.name) || /^(audio|video)\//.test(file.type)) return "media";
  return null;
}

/** Worst case of the transcript path: the quarantine's attempts on the text, then one prefill call. */
export function transcriptEstimateUsd(chars: number): number {
  const small = modelForTier("small");
  const prefill = worstCaseCallUsd({ model: modelForTier("mid").id, inputTokens: 2_000, maxTokens: 1_024 });
  return Math.round((estimateQxUsd(chars, small.inPerMTok, small.outPerMTok) + prefill) * 1e6) / 1e6;
}

const SPEAKERS = new Set(["prospect", "founder"]);
const INSTRUCTION = /(ignore|disregard)\s+(all\s+)?(previous|prior|above)\s+instructions|system prompt|you are now/i;

/** The quarantine's typed output, reduced to the prospect's and the founder's own statements. */
function keptStatements(out: unknown): { speaker: string; text: string }[] {
  const st = (out as { statements?: unknown })?.statements;
  if (!Array.isArray(st)) return [];
  return st
    .filter((x): x is { speaker: string; text: string } => !!x && typeof x === "object" && typeof (x as { speaker: unknown }).speaker === "string" && typeof (x as { text: unknown }).text === "string")
    .filter((x) => SPEAKERS.has(x.speaker) && !INSTRUCTION.test(x.text))
    .slice(0, 60)
    .map((x) => ({ speaker: x.speaker, text: x.text.slice(0, 400) }));
}

function typedPrefill(out: unknown): Prefill | null {
  const q = (out as { qualification?: Record<string, unknown> })?.qualification;
  if (!q || typeof q !== "object") return null;
  const qualification = Object.fromEntries(QUAL_KEYS.map((k) => [k, q[k] === "known" ? "known" : "unknown"])) as Prefill["qualification"];
  const ns = (out as { next_step?: unknown }).next_step;
  return { qualification, next_step: typeof ns === "string" && ns.length <= 200 && !INSTRUCTION.test(ns) ? ns : null };
}

export async function uploadRecording(
  db: Db,
  ctx: ActionContext,
  a: { meetingId: string; file: { name: string; type: string; bytes: Uint8Array }; estimateSeen?: boolean; nowMs: number },
  deps: UploadDeps,
): Promise<UploadResult> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "Only the Owner can add a recording." };
  if (!(await recordingEnabled(db, ctx.ws))) return { ok: false, code: "recording_off", message: RECORDING_OFF_MESSAGE };
  if (!(await meetingOf(db, ctx.ws, a.meetingId))) return { ok: false, code: "not_found", message: "That meeting was not found." };
  const consentId = await consentFor(db, ctx.ws, a.meetingId);
  if (!consentId) return { ok: false, code: "no_consent", message: NO_CONSENT_MESSAGE };
  const kind = kindOf(a.file);
  if (!kind) return { ok: false, code: "unsupported", message: "Add a transcript (.txt, .vtt, .srt, .md) or an audio or video file." };
  const size = a.file.bytes.byteLength;
  let text = "";
  if (kind === "transcript") {
    if (size > TRANSCRIPT_MAX_BYTES) return { ok: false, code: "too_large", message: "Transcripts can be up to 2 MB." };
    text = new TextDecoder("utf-8", { fatal: false }).decode(a.file.bytes);
    if (text.length > TRANSCRIPT_MAX_CHARS) return { ok: false, code: "too_large", message: "Transcripts can be up to 200,000 characters." };
  } else if (size > MEDIA_MAX_BYTES) {
    return { ok: false, code: "too_large", message: "Recordings can be up to 500 MB." };
  }
  if (deps.storage.status !== "ok") return { ok: false, code: "storage", message: "This device is low on storage, so the file wasn't kept." };

  // The transcript path is paid: estimate first, then reserve before any model call.
  let ledgerId: string | null = null;
  let usd = 0;
  if (kind === "transcript") {
    usd = transcriptEstimateUsd(text.length);
    if (!a.estimateSeen) return { ok: false, code: "needs_estimate", estimate: { usd } };
    const held = await reserve(db, { ws: ctx.ws, kind: "research", usd, nowMs: a.nowMs, zone: deps.zone ?? "UTC" });
    if (!held.ok) return { ok: false, code: "over_cap", message: held.message, estimate: { usd } };
    ledgerId = held.ledgerId;
  }

  const fileKey = `rec-${ctx.ws}-${a.meetingId}-${globalThis.crypto.randomUUID()}`;
  await deps.files.put(fileKey, a.file.bytes);
  const sha256 = await sha256Hex(a.file.bytes);
  const stored = await runAction(db, ctx, {
    name: "recording.upload",
    idempotencyId: `recording.upload:${fileKey}`,
    subject: a.meetingId,
    input: { kind, size },
    run: async (tx) => {
      await tx.query(
        "insert into meeting_recordings (workspace_id, meeting_id, kind, name, size, sha256, file_key, stored_at, consent_id) values ($1, $2, $3, $4, $5, $6, $7, to_timestamp($8 / 1000.0), $9)",
        [ctx.ws, a.meetingId, kind, a.file.name.slice(0, 200), size, sha256, fileKey, a.nowMs, consentId],
      );
      return null;
    },
  });
  if (!stored.ok) {
    await deps.files.del(fileKey);
    if (ledgerId) await release(db, ledgerId);
    return { ok: false, code: "forbidden", message: stored.message };
  }
  if (kind === "media") return { ok: true, kind, notice: MEDIA_NOTICE };

  // GC-G2: the raw text goes only to the quarantine; the prefill sees only its typed statements.
  try {
    const qx = await deps.agents.call("qx", { kind: "transcript", text, keepSpeakers: ["prospect", "founder"] });
    const statements = keptStatements(qx);
    const prefill = statements.length ? typedPrefill(await deps.agents.call("outcome_prefill", { statements })) : null;
    if (ledgerId) await settle(db, ledgerId, usd);
    return { ok: true, kind, prefill: prefill ?? undefined, notice: prefill ? undefined : "Nothing in the transcript could fill the outcome yet." };
  } catch {
    if (ledgerId) await settle(db, ledgerId, usd);
    return { ok: true, kind, notice: "The transcript is kept, but it couldn't be read just now." };
  }
}

/** Deleting a meeting removes its recordings, consent, rehearsals and private files (D631). */
export async function deleteMeeting(db: Db, ctx: ActionContext, a: { meetingId: string }, deps: { files?: PrivateFiles }): Promise<ActionResult<{ removed: number }>> {
  const keys = (await db.query<{ k: string }>("select file_key as k from meeting_recordings where workspace_id = $1 and meeting_id::text = $2", [ctx.ws, a.meetingId])).rows.map((r) => r.k);
  const r = await runAction(db, ctx, {
    name: "meeting.delete",
    idempotencyId: `meeting.delete:${a.meetingId}`,
    subject: a.meetingId,
    run: async (tx) => {
      await tx.query("delete from meeting_recordings where meeting_id = $1", [a.meetingId]);
      await tx.query("delete from call_consents where meeting_id = $1", [a.meetingId]);
      await tx.query("delete from rehearsal_sessions where meeting_id = $1", [a.meetingId]);
      await tx.query("update meetings set replaced_by = null where replaced_by = $1", [a.meetingId]);
      await tx.query("delete from meetings where id = $1 and workspace_id = $2", [a.meetingId, ctx.ws]);
      return { removed: keys.length };
    },
  });
  if (r.ok) {
    await deleteFiles(deps.files, keys);
    await sweepOrphanFiles(db, deps.files);
  }
  return r;
}
