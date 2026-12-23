/**
 * Setup actions for BP-04a's steps (contract rows SETUP.notice.ack, SETUP.company.url,
 * SETUP.company.text, SETUP.company.confirm). Every write goes through the one action wrapper
 * (runAction: Owner only in v1, an idempotency key per step and workspace, one transaction, one
 * audit row), so Back, a refresh, a double click or a second tab never repeats a write (UI-91,
 * DB-107). Reading the state never writes (UI-28).
 *
 * The profile carries a revision number: a save names the revision it was made from (`base`,
 * from readSetupState), so two tabs sending the same answer from the same state write once, and
 * an answer from an older state is refused instead of silently overwriting a newer one.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { startRun, finishRun, linkOutput } from "../ai/runlog";
import { modelForTier } from "../ai/registry";
import type { CallModelRequest } from "../ai/client";
import { checkSiteUrl, SITE_URL_MESSAGES, type SiteUrlRefusal } from "./site-url";
import {
  draftFromText,
  fieldErrors,
  normaliseFields,
  sameFields,
  type CompanyResearch,
  type AnswerField,
  type ProductProfile,
  type ProfileFields,
  type ProfileSource,
} from "./profile";
import { PROFILER_JOB, PROFILER_PROMPT_VERSION, PROFILER_TIER, type SiteFailure } from "./profiler";
import { researchCompany, type CompanyResearchDeps, type ResearchProgress } from "./company-research";

export const SETUP_ACTIONS = {
  ack: "setup.notice.ack",
  draft: "setup.company.draft",
  confirm: "setup.company.confirm",
} as const;

export interface SetupState {
  /** When the Owner acknowledged the data-use notice, or null. */
  noticeAckAt: string | null;
  profile: ProductProfile | null;
  /** The profile's revision as seen now: pass it back as `base` when saving. */
  version: string;
}

export type SetupErrorCode =
  | SiteUrlRefusal
  | SiteFailure
  | "notice_required"
  | "unavailable"
  | "busy"
  | "version_conflict"
  | "forbidden"
  | "read_only"
  | "quota_exceeded";

export type SetupResult =
  | { ok: true; applied: boolean; profile: ProductProfile | null }
  | {
      ok: false;
      code: SetupErrorCode;
      message: string;
      /** The field the message belongs to. */
      field?: "url" | "text" | AnswerField;
      /** Every answer's message, when confirming. */
      errors?: Partial<Record<AnswerField, string>>;
      /** True when the founder should be offered the text path instead. */
      textPath?: boolean;
    };

export const SETUP_MESSAGES: Record<Exclude<SetupErrorCode, SiteUrlRefusal | "forbidden" | "read_only" | "quota_exceeded" | "invalid">, string> = {
  notice_required: "Read how we use your data first.",
  unreachable: "We couldn't reach your site. Write about your company instead.",
  blocked: "Your site asks robots not to read it, so we didn't. Write about your company instead.",
  js_required: "Your site only shows its words with JavaScript, so we couldn't read it. Write about your company instead.",
  couldnt_read: "We couldn't read your site. Write about your company instead.",
  draft_failed: "We couldn't draft this from your site. Write about your company instead.",
  cost_cap: "Today's AI spending limit is used up. Write about your company instead.",
  bad_key: "Your Claude key didn't work, so we couldn't read your site. Check the key, or write about your company instead.",
  no_credit:
    "Your Claude account has no credit left, so we couldn't read your site. Add credit in the Claude Console and try again, or write about your company instead.",
  claude_busy: "Claude is busy or unreachable right now. Try again in a minute, or write about your company instead.",
  unavailable: "Reading your website needs Claude. Connect it, or write about your company instead.",
  busy: "Still reading your site.",
  version_conflict: "This changed in another tab. Reload and try again.",
};

type Reader = Pick<PgClient, "query">;

function parseProfile(raw: unknown): ProductProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const src = o.source as Record<string, unknown> | null | undefined;
  const source: ProfileSource | null =
    src && src.kind === "url" ? { kind: "url", url: s(src.url) } : src && src.kind === "text" ? { kind: "text", text: s(src.text) } : null;
  return {
    product: s(o.product),
    customer: s(o.customer),
    value: s(o.value),
    offering_kind: o.offering_kind === "services" ? "services" : "product",
    source,
    ...(o.research && typeof o.research === "object" ? { research: o.research as CompanyResearch } : {}),
    rev: Number.isFinite(Number(o.rev)) ? Number(o.rev) : 0,
    confirmed_at: typeof o.confirmed_at === "string" && o.confirmed_at ? o.confirmed_at : null,
  };
}

const versionOf = (p: ProductProfile | null): string => (p ? `r${p.rev}` : "none");

/** What setup has saved for this workspace. Read-only. */
export async function readSetupState(db: Reader, ws: string): Promise<SetupState> {
  const r = await db.query<{ p: unknown; at: string | null }>(
    `select w.product_profile as p,
            (select m.data_notice_ack_at::text from memberships m where m.workspace_id = w.id and m.role = 'owner'
               and m.status <> 'removed' order by m.created_at limit 1) as at
       from workspaces w where w.id = $1`,
    [ws],
  );
  const profile = parseProfile(r.rows[0]?.p ?? null);
  return { noticeAckAt: r.rows[0]?.at ?? null, profile, version: versionOf(profile) };
}

async function hexDigest(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

class StaleBase extends Error {}

function fail(code: SetupErrorCode, extra: Partial<Extract<SetupResult, { ok: false }>> = {}): SetupResult {
  const message = { ...SITE_URL_MESSAGES, ...SETUP_MESSAGES }[code as string] ?? "That didn't work. Try again.";
  return { ok: false, code, message, ...extra };
}

function fromAction<T>(r: ActionResult<T>, profile: ProductProfile | null): SetupResult {
  if (r.ok) return { ok: true, applied: r.applied, profile };
  return { ok: false, code: r.code === "version_conflict" ? "version_conflict" : r.code === "invalid" ? "invalid" : r.code === "sample_mode" ? "forbidden" : r.code, message: r.message };
}

/**
 * Saves a new profile revision inside the action's transaction, refusing it when the stored
 * revision is no longer `base` (another tab or an older screen). The key names the step, the
 * workspace, the base revision and the content, so an identical repeat is a no-op.
 */
async function saveProfile(
  db: Db,
  ctx: ActionContext,
  name: string,
  base: string,
  content: string,
  build: (cur: ProductProfile | null) => Omit<ProductProfile, "rev" | "confirmed_at">,
  confirm: boolean,
): Promise<SetupResult> {
  const key = `${name}:${ctx.ws}:${base}:${await hexDigest(content)}`;
  let saved: ProductProfile | null = null;
  try {
    const r = await runAction(db, ctx, {
      name,
      idempotencyId: key,
      subject: ctx.ws,
      run: async (tx) => {
        const cur = await tx.query<{ p: unknown }>("select product_profile as p from workspaces where id = $1 for update", [ctx.ws]);
        const current = parseProfile(cur.rows[0]?.p ?? null);
        if (versionOf(current) !== base) throw new StaleBase();
        const next = { ...build(current), rev: (current?.rev ?? 0) + 1, confirmed_at: null as string | null };
        const out = await tx.query<{ p: unknown }>(
          `update workspaces set product_profile = case when $3 then jsonb_set($2::jsonb, '{confirmed_at}', to_jsonb(now())) else $2::jsonb end
             where id = $1 returning product_profile as p`,
          [ctx.ws, JSON.stringify(next), confirm],
        );
        saved = parseProfile(out.rows[0]?.p ?? null);
        return null;
      },
    });
    if (r.ok && !r.applied) saved = (await readSetupState(db, ctx.ws)).profile;
    return fromAction(r, saved);
  } catch (e) {
    if (e instanceof StaleBase) return fail("version_conflict");
    throw e;
  }
}

/** SETUP.notice.ack: stores the Owner's acknowledgement of the data-use notice, once. */
export async function ackDataNotice(db: Db, ctx: ActionContext): Promise<SetupResult> {
  const r = await runAction(db, ctx, {
    name: SETUP_ACTIONS.ack,
    idempotencyId: `${SETUP_ACTIONS.ack}:${ctx.ws}`,
    subject: ctx.ws,
    run: async (tx) => {
      await tx.query(
        `update memberships set data_notice_ack_at = now()
          where workspace_id = $1 and role = 'owner' and status <> 'removed' and data_notice_ack_at is null`,
        [ctx.ws],
      );
      return null;
    },
  });
  return fromAction(r, null);
}

async function noticeAcked(db: Reader, ws: string): Promise<boolean> {
  return (await readSetupState(db, ws)).noticeAckAt !== null;
}

/** SETUP.company.text: the founder's own words become a draft to confirm. */
export async function saveTextDraft(db: Db, ctx: ActionContext, input: { text: string; base: string }): Promise<SetupResult> {
  const d = draftFromText(input.text);
  if (!d.ok) return { ok: false, code: "invalid", message: d.message, field: "text" };
  if (ctx.role !== "owner") return fail("forbidden", { message: "You don't have permission to do that." });
  if (!(await noticeAcked(db, ctx.ws))) return fail("notice_required");
  const text = input.text.trim();
  const state = await readSetupState(db, ctx.ws);
  const p = state.profile;
  if (p && !p.confirmed_at && p.source?.kind === "text" && p.source.text === text && state.version === input.base) {
    return { ok: true, applied: false, profile: p };
  }
  return saveProfile(db, ctx, SETUP_ACTIONS.draft, input.base, `text:${text}`, () => ({ ...d.fields, source: { kind: "text", text } }), false);
}

const reading = new Set<string>();

/**
 * SETUP.company.url: reads the founder's site and public pages about the company and its founders
 * (company-research.ts, D267) and saves the draft.
 * Nothing is fetched before the data-use notice is acknowledged, or for an address that is not
 * a public website. Every failure is a plain message and offers the text path.
 */
export async function readSite(
  db: Db,
  ctx: ActionContext,
  input: { url: string; base: string; deps: CompanyResearchDeps | null; onProgress?: (p: ResearchProgress) => void },
): Promise<SetupResult> {
  if (ctx.role !== "owner") return fail("forbidden", { message: "You don't have permission to do that." });
  if (!(await noticeAcked(db, ctx.ws))) return fail("notice_required");
  const checked = checkSiteUrl(input.url);
  if (!checked.ok) return { ok: false, code: checked.reason, message: checked.message, field: "url", textPath: false };
  if (!input.deps) return fail("unavailable", { textPath: true });
  const flight = `${ctx.ws}:${checked.url}`;
  if (reading.has(flight)) return fail("busy");
  reading.add(flight);
  try {
    const deps = input.deps;
    let runId: string | null = null;
    // The profiler's model call is logged as one run (F-X-07), with its non-null request id.
    const model = async (req: CallModelRequest) => {
      const run = await startRun(db, { ws: ctx.ws, jobType: PROFILER_JOB, model: modelForTier(PROFILER_TIER).id, promptVersion: PROFILER_PROMPT_VERSION });
      runId = run.runId;
      const result = await deps.model(req);
      await finishRun(db, run.runId, { result, input: req.messages, output: result.text });
      return result;
    };
    const r = await researchCompany(checked.url, { ...deps, model }, input.onProgress);
    if (!r.ok) return fail(r.code, { textPath: r.code !== "linkedin", field: "url" });
    const fields = normaliseFields(r.fields);
    const saved = await saveProfile(
      db,
      ctx,
      SETUP_ACTIONS.draft,
      input.base,
      `url:${checked.url}:${JSON.stringify(fields)}`,
      () => ({ ...fields, source: { kind: "url", url: checked.url }, research: r.research }),
      false,
    );
    if (saved.ok && saved.applied && runId) await linkOutput(db, { ws: ctx.ws, runId, kind: "product_profile" });
    return saved;
  } finally {
    reading.delete(flight);
  }
}

/** SETUP.company.confirm: the founder's checked answers become the confirmed profile. */
export async function confirmProfile(db: Db, ctx: ActionContext, input: { fields: ProfileFields; base: string; removedFounders?: readonly string[] }): Promise<SetupResult> {
  const errors = fieldErrors(input.fields);
  const first = (["product", "customer", "value"] as const).find((k) => errors[k]);
  if (first) return { ok: false, code: "invalid", message: errors[first] as string, field: first, errors };
  if (ctx.role !== "owner") return fail("forbidden", { message: "You don't have permission to do that." });
  if (!(await noticeAcked(db, ctx.ws))) return fail("notice_required");
  const fields = normaliseFields(input.fields);
  const state = await readSetupState(db, ctx.ws);
  const removed = new Set(input.removedFounders ?? []);
  // A removed founder's own facts go too.
  const about = (value: string) => [...removed].some((n) => value.includes(n));
  const removes = state.profile?.research?.founders.some((f) => removed.has(f.name)) ?? false;
  if (state.profile?.confirmed_at && !removes && sameFields(state.profile, fields)) return { ok: true, applied: false, profile: state.profile };
  return saveProfile(
    db,
    ctx,
    SETUP_ACTIONS.confirm,
    input.base,
    JSON.stringify(removes ? [fields, [...removed].sort()] : fields),
    (cur) => ({
      ...fields,
      source: cur?.source ?? null,
      ...(cur?.research
        ? {
            research: {
              ...cur.research,
              founders: cur.research.founders.filter((f) => !removed.has(f.name)),
              facts: cur.research.facts.filter((f) => !f.field.startsWith("founder") || !about(f.value)),
            },
          }
        : {}),
    }),
    true,
  );
}
