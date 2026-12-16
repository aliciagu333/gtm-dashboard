/**
 * Stage artifacts (F-S6-11, D604): the mutual action plan, "what an AI will tell them about us"
 * with rebuttals, the consent script and the lookalike accounts. Each is linked from its stage
 * kit and opens as an editable draft for the founder; the app never sends one. An artifact is
 * stored per meeting (it survives a kit rebuild) and saved through the action wrapper.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import type { KitStage } from "../meetings/kit-stages";
import { CONSENT_REFERENCE, consentScriptBody } from "./consent";

type Reader = Pick<PgClient, "query">;

export const ARTIFACT_KINDS = ["mutual_action_plan", "ai_perception", "consent_script", "lookalikes"] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

export const ARTIFACT_TITLES: Readonly<Record<ArtifactKind, string>> = {
  mutual_action_plan: "Mutual action plan",
  ai_perception: "What an AI will tell them about us",
  consent_script: "Consent script",
  lookalikes: "Lookalike accounts",
};

export const ARTIFACT_MAX_CHARS = 20_000;
export const ARTIFACT_MESSAGES = {
  saved: "Saved. It stays a draft for you; nothing is sent.",
  tooLong: `Keep it under ${ARTIFACT_MAX_CHARS.toLocaleString("en-US")} characters.`,
  unknown: "That artifact isn't in this workspace.",
} as const;

/** Which artifacts each kit stage links (MEETING_KIT_SPEC "Every stage", pilot "Prepares", handoff). */
export function artifactsForStage(stage: KitStage): ArtifactKind[] {
  const out: ArtifactKind[] = ["ai_perception", "consent_script"];
  if (stage === "pilot" || stage === "proposal" || stage === "close") out.unshift("mutual_action_plan");
  if (stage === "handoff") out.push("lookalikes");
  return out;
}

interface KitRow {
  meeting_id: string;
  stage: KitStage;
}

async function kitRow(db: Reader, ws: string, kitId: string): Promise<KitRow | null> {
  const r = await db.query<KitRow>("select meeting_id, stage from meeting_kits where id = $1 and workspace_id = $2", [kitId, ws]);
  return r.rows[0] ?? null;
}

export async function artifactLinks(db: Reader, ws: string, kitId: string): Promise<Array<{ kind: ArtifactKind; title: string; href: string }>> {
  const k = await kitRow(db, ws, kitId);
  if (!k) return [];
  return artifactsForStage(k.stage).map((kind) => ({
    kind,
    title: ARTIFACT_TITLES[kind],
    href: `/meetings?id=${encodeURIComponent(k.meeting_id)}&artifact=${kind}`,
  }));
}

export interface Artifact {
  /** Stable id: `<meetingId>:<kind>` (the row is created on the first save). */
  id: string;
  kind: ArtifactKind;
  title: string;
  draft: true;
  editable: true;
  body: string;
  source?: { name: string; url: string; asOf: string };
}

async function profileOf(db: Reader, ws: string): Promise<{ product: string; customer: string; value: string } | null> {
  const r = await db.query<{ p: { product?: string; customer?: string; value?: string } | null }>("select product_profile as p from workspaces where id = $1", [ws]);
  const p = r.rows[0]?.p;
  return p?.product ? { product: p.product, customer: p.customer ?? "", value: p.value ?? "" } : null;
}

async function kitLines(db: Reader, ws: string, meetingId: string, keys: string[]): Promise<string[]> {
  const r = await db.query<{ content: { sections?: Array<{ key: string; items?: Array<{ text: string }> }> } }>(
    "select content from meeting_kits where workspace_id = $1 and meeting_id = $2 order by kit_version desc limit 1",
    [ws, meetingId],
  );
  const secs = r.rows[0]?.content?.sections ?? [];
  return secs.filter((s) => keys.includes(s.key)).flatMap((s) => (s.items ?? []).map((i) => i.text));
}

/** The first draft of an artifact, from the kit and the founder's own profile (no model call). */
async function firstDraft(db: Reader, ws: string, meetingId: string, kind: ArtifactKind): Promise<string> {
  if (kind === "consent_script") return consentScriptBody();
  if (kind === "mutual_action_plan") {
    const steps = await kitLines(db, ws, meetingId, ["next_step", "prepares"]);
    return [
      "Mutual action plan (a draft for you and them to agree; nothing is sent from here).",
      "",
      "Success criteria we agreed:",
      "- ",
      "",
      "Steps, owners and dates:",
      ...(steps.length ? steps.map((s) => `- ${s} (owner, date)`) : ["- Week 1: kickoff (owner, date)", "- Week 2: first results review (owner, date)"]),
      "- Decision meeting (owner, date)",
    ].join("\n");
  }
  if (kind === "ai_perception") {
    const p = await profileOf(db, ws);
    const objections = await kitLines(db, ws, meetingId, ["objections", "security_objections"]);
    return [
      "Before the meeting, ask an AI assistant what it knows about you, the way their team will.",
      p ? `What it should say: ${p.product}, for ${p.customer}. ${p.value}` : "What it should say: your product, who it is for, and the result it brings.",
      "",
      "What it may get wrong, and your answer:",
      ...(objections.length ? objections.map((o) => `- ${o}: your answer`) : ["- A small or new company: your answer", "- An older version of your product: your answer"]),
    ].join("\n");
  }
  return [
    "Companies like this one, to research next. One per line: domain, name.",
    "Nothing is added until you confirm the estimate.",
  ].join("\n");
}

function parseId(id: string): { meetingId: string; kind: ArtifactKind } | null {
  const [meetingId, kind] = id.split(":");
  return meetingId && (ARTIFACT_KINDS as readonly string[]).includes(kind) ? { meetingId, kind: kind as ArtifactKind } : null;
}

export async function openArtifact(db: Reader, ws: string, input: { kitId: string; kind: ArtifactKind }): Promise<Artifact> {
  const k = await kitRow(db, ws, input.kitId);
  if (!k) throw new Error(ARTIFACT_MESSAGES.unknown);
  return openArtifactFor(db, ws, k.meeting_id, input.kind);
}

export async function openArtifactFor(db: Reader, ws: string, meetingId: string, kind: ArtifactKind): Promise<Artifact> {
  const r = await db.query<{ body: string }>("select body from kit_artifacts where workspace_id = $1 and meeting_id = $2 and kind = $3", [ws, meetingId, kind]);
  const body = r.rows[0]?.body ?? (await firstDraft(db, ws, meetingId, kind));
  const a: Artifact = { id: `${meetingId}:${kind}`, kind, title: ARTIFACT_TITLES[kind], draft: true, editable: true, body };
  if (kind === "consent_script") a.source = { name: CONSENT_REFERENCE.source.name, url: CONSENT_REFERENCE.source.url, asOf: CONSENT_REFERENCE.asOf };
  return a;
}

/** ART.open → save: the founder's edit of a draft artifact (audit row; nothing is sent). */
export async function saveArtifact(db: Db, ctx: ActionContext, input: { artifactId: string; body: string; idempotencyId: string }): Promise<ActionResult<{ id: string }>> {
  const ref = parseId(input.artifactId);
  return runAction(db, ctx, {
    name: "kit.artifact.save",
    idempotencyId: input.idempotencyId,
    input: input.body,
    subject: input.artifactId,
    validate: (b) => (!ref ? ARTIFACT_MESSAGES.unknown : typeof b !== "string" || b.length > ARTIFACT_MAX_CHARS ? ARTIFACT_MESSAGES.tooLong : true),
    run: async (tx) => {
      const m = await tx.query("select 1 from meetings where id = $1 and workspace_id = $2", [ref!.meetingId, ctx.ws]);
      if (m.rows.length === 0) throw new Error(ARTIFACT_MESSAGES.unknown);
      await tx.query(
        `insert into kit_artifacts (workspace_id, meeting_id, kind, body) values ($1, $2, $3, $4)
         on conflict (meeting_id, kind) do update set body = excluded.body, updated_at = now()`,
        [ctx.ws, ref!.meetingId, ref!.kind, input.body],
      );
      return { id: input.artifactId };
    },
  });
}
