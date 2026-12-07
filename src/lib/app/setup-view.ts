/**
 * Setup wizard wiring (client-only, BP-04a). Builds the wizard's API over the browser database:
 * the step registry (BP-04a's notice and "Your company", BP-04b's stage, sales cycle and pace;
 * later prompts register theirs here),
 * the setup actions (all through the shared action wrapper), and the setup profiler's
 * dependencies. Loaded on demand with import() so the storage code stays out of the first-load
 * bundle (UI-92).
 *
 * Profiler wiring: under e2e (window.__GTM_E2E__) the founder's site comes from the in-browser
 * fake web (CT-1 contracts). In normal use the URL path needs BP-03b's research client and
 * BP-03c's QX; until they merge, readSite answers "isn't switched on yet" and offers the text
 * path, which alone completes the step (F-S1-04).
 */
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { E2EConfig } from "./fakes-bridge";
import type { SetupApi, SetupView } from "./setup-types";
import type { ProfilerDeps } from "@/lib/setup/profiler";
import { createSetupRegistry, registerSetupSteps } from "@/lib/setup/registry";
import { registerTestStep3 } from "@/lib/setup/test-step";
import { registerStageSteps } from "@/lib/stage/setup-steps";
import { pickSalesCycle, pickTraction, savePace } from "@/lib/stage/actions";
import { readCurrentStage } from "@/lib/stage/config";
import { ackDataNotice, confirmProfile, readSetupState, readSite, saveTextDraft } from "@/lib/setup/actions";
import { callModelWithBudget } from "@/lib/cost/guarded";
import { nowMs } from "@/lib/clock";
import { founderZone } from "./cost-view";

/** The e2e setup flags this module honours (window.__GTM_E2E__ only, never in production). */
export interface SetupE2EFlags {
  /** The data-use notice is already acknowledged (through the real action). */
  noticeAcked?: boolean;
  /** BP-04a's steps are done: notice acknowledged and a confirmed product profile. */
  setup?: string;
  /** The confirmed profile's offering kind. */
  offering?: "product" | "services";
  /** Register the test stand-in for step 3 (D167) when no prompt has registered one. */
  fakeStep3?: boolean;
}

const flags = (cfg: E2EConfig | null): SetupE2EFlags => (cfg ?? {}) as SetupE2EFlags;
const ownerCtx = (ws: string): ActionContext => ({ role: "owner", ws, actorId: null });
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** e2e only: bring BP-04a's steps to a known state through the real actions (idempotent). */
export async function seedSetupForE2E(db: Db, ws: string, cfg: E2EConfig): Promise<void> {
  const f = flags(cfg);
  const done = f.setup === "company_done" || f.setup === "complete";
  if (f.noticeAcked || done) await ackDataNotice(db, ownerCtx(ws));
  if (done) {
    const s = await readSetupState(db, ws);
    if (!s.profile?.confirmed_at) {
      await confirmProfile(db, ownerCtx(ws), {
        fields: { product: "Docs search", customer: "Support teams", value: "Faster answers", offering_kind: f.offering ?? "product" },
        base: s.version,
      });
    }
  }
}

async function profilerDeps(db: Db, ws: string, cfg: E2EConfig | null): Promise<ProfilerDeps | null> {
  if (!cfg) return null; // until BP-03b and BP-03c merge (see the header)
  const { fakeSetupWeb } = await import("@/fakes/setup-web");
  const web = fakeSetupWeb();
  return {
    research: web.research,
    sources: web.sources,
    qx: web.qx,
    model: (req) => callModelWithBudget(req, { db, ws, kind: "research", zone: founderZone(), transport: web.transport, nowMs, sleep }),
  };
}

export function createSetupApi(db: Db, ws: string, cfg: E2EConfig | null): SetupApi {
  const registry = createSetupRegistry();
  registerSetupSteps(registry, db);
  registerStageSteps(registry, db);
  if (flags(cfg).fakeStep3) registerTestStep3(registry); // a no-op now: BP-04b's real step 3 holds order 30
  const ctx = ownerCtx(ws);
  const idem = (label: string): string => `${label}:${crypto.randomUUID()}`;
  const said = (r: { ok: true } | { ok: false; message: string }): string | null => (r.ok ? null : r.message);
  return {
    async load(): Promise<SetupView> {
      const resume = await registry.resumeAt({ ws });
      return {
        steps: registry.steps().map((s) => ({ id: s.id, order: s.order })),
        resumeId: resume?.id ?? null,
        state: await readSetupState(db, ws),
        stage: await readCurrentStage(db, ws),
      };
    },
    ack: () => ackDataNotice(db, ctx),
    readSite: async (url, base) => readSite(db, ctx, { url, base, deps: await profilerDeps(db, ws, cfg) }),
    saveText: (text, base) => saveTextDraft(db, ctx, { text, base }),
    confirm: (fields, base) => confirmProfile(db, ctx, { fields, base }),
    pickStage: async (traction) => said(await pickTraction(db, ctx, { traction, idempotencyId: idem("stage") })),
    pickCycle: async (cycle) => said(await pickSalesCycle(db, ctx, { cycle, idempotencyId: idem("cycle") })),
    savePace: async (minutes, weeklyGoal) => said(await savePace(db, ctx, { minutes, weeklyGoal, idempotencyId: idem("pace") })),
  };
}
