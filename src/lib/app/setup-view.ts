/**
 * Setup wizard wiring (client-only, BP-04a). Builds the wizard's API over the browser database:
 * the step registry (BP-04a's notice and "Your company", BP-04b's stage, sales cycle and pace;
 * later prompts register theirs here),
 * the setup actions (all through the shared action wrapper), and the setup profiler's
 * dependencies. Loaded on demand with import() so the storage code stays out of the first-load
 * bundle (UI-92).
 *
 * Profiler wiring: under e2e (window.__GTM_E2E__) the founder's site comes from the in-browser
 * fake web (CT-1 contracts). In normal use the URL path runs BP-03b's research client and
 * BP-03c's QX on the founder's own key; with no key yet, readSite offers the text path, which
 * alone completes the step (F-S1-04).
 */
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { E2EConfig } from "./fakes-bridge";
import type { SetupApi, SetupView } from "./setup-types";
import type { ProfilerDeps } from "@/lib/setup/profiler";
import { createSetupRegistry, registerSetupSteps } from "@/lib/setup/registry";
import { registerTestStep3 } from "@/lib/setup/test-step";
import { registerStageSteps } from "@/lib/stage/setup-steps";
import type { Step0Handlers } from "@/components/setup/Step0Step";
import type { KeyStore } from "@/lib/ai/keystore";
import { registerStep0 } from "@/lib/research/step0";
import { loadStep0View } from "./step0-view";
import { pickSalesCycle, pickTraction, savePace } from "@/lib/stage/actions";
import { readCurrentStage } from "@/lib/stage/config";
import { ackDataNotice, confirmProfile, readSetupState, readSite, saveTextDraft } from "@/lib/setup/actions";
import { callModelWithBudget } from "@/lib/cost/guarded";
import { nowMs } from "@/lib/clock";
import { founderZone } from "./cost-view";
import { createFirstValueApi } from "./first-value-view";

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
  /** BP-10: step 2 done, so Today shows first value starting. */
  setupAt?: "first_value";
}

const flags = (cfg: E2EConfig | null): SetupE2EFlags => (cfg ?? {}) as SetupE2EFlags;
const ownerCtx = (ws: string): ActionContext => ({ role: "owner", ws, actorId: null });
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** e2e only: bring BP-04a's steps to a known state through the real actions (idempotent). */
export async function seedSetupForE2E(db: Db, ws: string, cfg: E2EConfig): Promise<void> {
  const f = flags(cfg);
  // BP-05a's "stage_done" (steps up to the sales cycle) includes BP-04a's steps.
  // BP-10's setupAt "first_value": step 2 done, first value about to start.
  const done = f.setup === "company_done" || f.setup === "complete" || f.setup === "stage_done" || f.setupAt === "first_value";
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

async function profilerDeps(db: Db, ws: string, cfg: E2EConfig | null, keyStore: KeyStore | null): Promise<ProfilerDeps | null> {
  if (cfg) {
    const { fakeSetupWeb } = await import("@/fakes/setup-web");
    const web = fakeSetupWeb();
    return {
      research: web.research,
      sources: web.sources,
      qx: web.qx,
      model: (req) => callModelWithBudget(req, { db, ws, kind: "research", zone: founderZone(), transport: web.transport, nowMs, sleep }),
    };
  }
  // Normal use: BP-03b's research client and BP-03c's QX on the founder's own Claude key, every
  // call reserved on BP-03d's ledger first. No key yet: readSite offers the text path (F-S1-04).
  if (!keyStore || !(await keyStore.has())) return null;
  const [{ anthropicTransport }, { createResearchClient, ledgerCostDeps }, { createSourceReader }, { createQuarantine }] = await Promise.all([
    import("@/lib/ai/transport"),
    import("@/lib/research/client"),
    import("@/lib/research/store"),
    import("@/lib/compliance/qx"),
  ]);
  const transport = anthropicTransport(() => keyStore.get());
  const zone = founderZone();
  const cost = ledgerCostDeps(db, ws, { nowMs, zone });
  return {
    research: createResearchClient({ db, ws, transport, nowMs, sleep, ...cost }),
    sources: createSourceReader(db, ws),
    qx: createQuarantine({ db, ws, transport, nowMs, sleep, reserve: (usd) => cost.reserve(usd, { kind: "web_fetch", calls: 1 }), settle: cost.settle }),
    model: (req) => callModelWithBudget(req, { db, ws, kind: "research", zone, transport, nowMs, sleep }),
  };
}

/** BP-05a step 0's saves, through the action wrapper (the wizard moves on when one finishes the step). */
function step0Api(db: Db, ws: string, cfg: E2EConfig | null, keyStore: KeyStore | null): Step0Handlers {
  const ctx = ownerCtx(ws);
  const idem = (label: string): string => `${label}:${crypto.randomUUID()}`;
  const loading = { ok: false as const, message: "Still loading. Try again." };
  return {
    saveHypothesis: async (h) => {
      const r = await (await import("@/lib/research/step0")).saveHypothesis(db, ctx, { ...h, idempotencyId: idem("hypothesis") });
      return r.ok ? { ok: true, data: null } : { ok: false, message: r.message };
    },
    add: async (kind, nameOrDomain) => {
      const r = await (await import("@/lib/research/step0")).addStep0Customer(db, ctx, { kind, nameOrDomain, idempotencyId: idem("customer") });
      return r.ok ? { ok: true, data: await loadStep0View(db, ws) } : { ok: false, message: r.message };
    },
    preview: async (kind, file) => {
      const [{ previewStep0Import }, { parseSliced }] = await Promise.all([import("@/lib/research/step0"), import("./step0-view")]);
      let sample: { name: string; domain: string | null }[] = [];
      const r = await previewStep0Import(db, ctx, {
        kind,
        file,
        parse: async (fl, k, existing) => {
          const out = await parseSliced(fl, k, existing);
          if (!("refused" in out)) sample = out.rows.slice(0, 20).map((c) => ({ name: c.name, domain: c.domain }));
          return out;
        },
      });
      if (!r.ok || !r.data) return { ok: false, message: r.ok ? "This file couldn't be read." : r.message };
      return { ok: true, data: { ...r.data, sample } };
    },
    confirmImport: async (previewId) => {
      const r = await (await import("@/lib/research/step0")).confirmStep0Import(db, ctx, { previewId, idempotencyId: idem("import") });
      if (!r.ok) return { ok: false, message: r.message };
      return { ok: true, data: { saved: r.data?.saved ?? 0, view: await loadStep0View(db, ws) } };
    },
    cancelImport: async (previewId) => {
      await (await import("@/lib/research/step0")).cancelStep0Import(db, ctx, { previewId });
    },
    findFacts: async () => {
      if (!cfg && !keyStore) return loading;
      if (!cfg && !(await keyStore!.has())) {
        return { ok: false, message: "Add your Claude key in Settings, then come back: the agent needs it to find the shared facts." };
      }
      const { findSharedFacts } = await import("@/lib/research/pattern");
      const transport = cfg
        ? (await import("./fakes-bridge")).fakeAnthropicTransport()
        : (await import("@/lib/ai/transport")).anthropicTransport(() => keyStore!.get());
      const r = await findSharedFacts(db, ctx, { transport, nowMs, sleep, zone: founderZone() });
      return r.ok ? { ok: true, data: r.facts } : { ok: false, message: r.message };
    },
    confirmFacts: async (facts) => {
      const r = await (await import("@/lib/research/step0")).confirmPattern(db, ctx, { facts, idempotencyId: idem("pattern") });
      return r.ok ? { ok: true, data: null } : { ok: false, message: r.message };
    },
  };
}

export function createSetupApi(db: Db, ws: string, cfg: E2EConfig | null, keyStore: KeyStore | null = null): SetupApi {
  const registry = createSetupRegistry();
  registerSetupSteps(registry, db);
  registerStageSteps(registry, db);
  registerStep0(registry, db);
  if (flags(cfg).fakeStep3) registerTestStep3(registry); // a no-op now: BP-04b's real step 3 holds order 30
  // BP-10 first value, right after step 2. It never blocks setup (always "done"), so a founder who
  // leaves resumes at step 3; it shows when step 2's "Looks right" moves on. In e2e it shows only
  // when the test asks for the first-value fakes, so earlier prompts' setup e2e keep their flow (D433).
  if (!cfg || (cfg as { firstValue?: string }).firstValue) registry.register({ id: "first_value", order: 25, home: "BP-10", isDone: async () => true });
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
        step0: (await readCurrentStage(db, ws)) ? await loadStep0View(db, ws) : null,
      };
    },
    ack: () => ackDataNotice(db, ctx),
    readSite: async (url, base) => readSite(db, ctx, { url, base, deps: await profilerDeps(db, ws, cfg, keyStore) }),
    saveText: (text, base) => saveTextDraft(db, ctx, { text, base }),
    confirm: (fields, base) => confirmProfile(db, ctx, { fields, base }),
    pickStage: async (traction) => said(await pickTraction(db, ctx, { traction, idempotencyId: idem("stage") })),
    pickCycle: async (cycle) => said(await pickSalesCycle(db, ctx, { cycle, idempotencyId: idem("cycle") })),
    savePace: async (minutes, weeklyGoal) => said(await savePace(db, ctx, { minutes, weeklyGoal, idempotencyId: idem("pace") })),
    step0: step0Api(db, ws, cfg, keyStore),
    firstValue: createFirstValueApi(db, ws, cfg, keyStore),
  };
}
