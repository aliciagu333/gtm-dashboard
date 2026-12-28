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
import type { HealthOutcome, LegalSaveOutcome, SendingSetupApi, SetupApi, SetupView } from "./setup-types";
import type { CompanyResearchDeps } from "@/lib/setup/company-research";
import { createSetupRegistry, registerSetupSteps } from "@/lib/setup/registry";
import { registerTestStep3 } from "@/lib/setup/test-step";
import { registerStageSteps } from "@/lib/stage/setup-steps";
import type { Step0Handlers } from "@/components/setup/Step0Step";
import { maskKey, type KeyStore } from "@/lib/ai/keystore";
import { claudeSkipped, registerClaudeStep, skipClaude } from "@/lib/setup/claude-step";
import { skipStep0, step0Skipped } from "@/lib/setup/step0-skip";
import { registerStep0 } from "@/lib/research/step0";
import { registerSendingSteps } from "@/lib/setup/sending-steps";
import type { DohTransport } from "@/lib/mail/dns";
import type { GmailAdapter } from "@/lib/mail/gmail";
import type { DomainVerdict, TestMessageLike } from "@/lib/health/domain";
import { registerBookingStep } from "@/lib/booking/setup-step";
import { loadStep0View } from "./step0-view";
import { pickSalesCycle, pickTraction, readSetupAnswers, savePace } from "@/lib/stage/actions";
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
  /** Show the "Connect Claude" step (D264); off by default in e2e so earlier prompts' setup tests keep their flow. */
  claudeStep?: boolean;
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
  // Read first, so a reload of an e2e page writes nothing (UI-92, D219).
  if ((f.noticeAcked || done) && (await readSetupState(db, ws)).noticeAckAt === null) await ackDataNotice(db, ownerCtx(ws));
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

async function maskedKey(store: KeyStore): Promise<string | null> {
  const raw = await store.get();
  return raw ? maskKey(raw) : null;
}

async function profilerDeps(db: Db, ws: string, cfg: E2EConfig | null, keyStore: KeyStore | null): Promise<CompanyResearchDeps | null> {
  if (cfg) {
    const { fakeSetupWeb } = await import("@/fakes/setup-web");
    const web = fakeSetupWeb();
    return {
      research: web.research,
      sources: web.sources,
      qx: web.qx,
      nowMs,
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
    // The founder asked us to read their whole site, so one host may be read more often than a prospect's.
    research: createResearchClient({ db, ws, transport, nowMs, sleep, ...cost, perHostLimit: 35 }),
    sources: createSourceReader(db, ws),
    nowMs,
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
        return { ok: false, message: "The agent needs Claude to find the shared facts. Connect Claude in Settings, then press this again." };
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

/** The founder's own DNS-over-HTTPS lookups (Google's public JSON resolver; CSP allows dns.google). */
const realDoh: DohTransport = async (url) => {
  const r = await fetch(url, { headers: { accept: "application/dns-json" } });
  return { status: r.status, body: await r.json().catch(() => null) };
};

const NO_GMAIL = "Connect Gmail first, then send the test.";

/**
 * BP-11 steps 6, 8 and 9 and the setup tracker. Under e2e the DNS answers come from the
 * in-browser DoH fake (cfg.dns), Gmail is the in-browser fake, and the founder's test message
 * is cfg.testMessage. In normal use DNS goes to dns.google and the test message is read back
 * from the founder's own Gmail when this tab has Gmail access.
 */
function sendingApi(db: Db, ws: string, cfg: E2EConfig | null, email: () => string | null, keyStore: KeyStore | null, opts: SetupApiOptions): SendingSetupApi {
  const gmail = opts.gmail ?? (() => null);
  const ctx = ownerCtx(ws);
  const idem = (label: string): string => `${label}:${crypto.randomUUID()}`;
  const domainOf = (a: string | null): string | null => {
    const d = a?.split("@")[1]?.trim().toLowerCase();
    return d && d.includes(".") ? d : null;
  };
  const doh = async (): Promise<DohTransport> => {
    if (cfg?.dns) return (await import("@/fakes/doh")).fakeDohTransport(cfg.dns, domainOf(email()) ?? "");
    return realDoh;
  };
  const testMessage = async (): Promise<TestMessageLike | null> => {
    if (cfg) {
      if (!cfg.testMessage) return null;
      return (await import("@/fakes/doh")).fakeTestMessage(cfg.testMessage, email() ?? "");
    }
    const g = gmail();
    if (!g) return null;
    const { TEST_SUBJECT } = await import("@/lib/health/test-mail");
    const found = await g.search(`in:inbox subject:"${TEST_SUBJECT}" newer_than:2d`, 1);
    if (!found.ok || found.data.length === 0) return null;
    const m = await g.getMessage(found.data[0].id, "metadata");
    return m.ok ? { headers: m.data.headers } : null;
  };
  const readMode = async () => (await import("@/lib/setup/inbox")).readSendMode(db, ws);
  return {
    canConnectGmail: !!opts.connectGmail,
    gmailAddress: () => opts.gmailAddress?.() ?? null,
    gmailReady: () => !!opts.gmail?.(),
    connectGmail: async () => (opts.connectGmail ? opts.connectGmail() : { ok: false, message: "Still loading. Try again." }),
    sendMode: readMode,
    chooseMode: async (mode) => {
      const r = await (await import("@/lib/setup/inbox")).chooseSendMode(db, ctx, { mode, idempotencyId: idem("inbox") });
      if (!r.ok) return r.message;
      // The manual footer reads the founder's address from settings_local ('founder_email').
      if (mode === "manual") await (await import("./manual-view")).rememberFounderAddress(db, email());
      return null;
    },
    async health() {
      const founderEmail = email();
      const { isFreeGmailDomain, evaluateDomain } = await import("@/lib/health/domain");
      const domain = domainOf(founderEmail);
      const freeGmail = domain !== null && isFreeGmailDomain(domain);
      let verdict = null;
      if (freeGmail && founderEmail) {
        verdict = await evaluateDomain({ fromAddress: founderEmail, doh: realDoh, testMessage: null });
      } else if (domain) {
        verdict = await storedVerdict(db, domain);
      }
      return { fromAddress: founderEmail, domain, sendMode: await readMode(), verdict, freeGmail };
    },
    async recheck(): Promise<HealthOutcome> {
      const founderEmail = email();
      if (!founderEmail) return { ok: false, message: "Sign in again so we know your sending address." };
      const { recheckDomain } = await import("@/lib/health/domain");
      const r = await recheckDomain(db, ctx, {
        fromAddress: founderEmail,
        doh: await doh(),
        testMessage: await testMessage(),
        nowMs: nowMs(),
        idempotencyId: idem("recheck"),
      });
      if (!r.ok) return { ok: false, message: r.message };
      if (!r.data) return { ok: false, message: "Couldn't check right now, try again." };
      return { ok: true, verdict: r.data };
    },
    async sendTest() {
      const founderEmail = email();
      if (!founderEmail) return "Sign in again so we know your address.";
      const g = gmail();
      if (!g) return NO_GMAIL;
      const { sendTestToMyself } = await import("@/lib/health/test-mail");
      const r = await sendTestToMyself(db, ctx, { gmail: g, founderEmail, nowMs: nowMs(), idempotencyId: idem("testmail") });
      return r.ok ? null : r.message;
    },
    shareSteps: async (verdict) => (await import("@/lib/health/domain")).shareableSteps(verdict, { domain: domainOf(email()) ?? "" }),
    async legal() {
      const li = await (await import("@/lib/legal/identity")).readLegalIdentity(db, ws);
      return li;
    },
    async saveLegal(v): Promise<LegalSaveOutcome> {
      const { saveLegalIdentity, LEGAL_MESSAGES } = await import("@/lib/legal/identity");
      const r = await saveLegalIdentity(db, ctx, { ...v, idempotencyId: idem("legal") });
      if (r.ok) return { ok: true };
      const field = (Object.keys(LEGAL_MESSAGES) as Array<keyof typeof LEGAL_MESSAGES>).find((k) => LEGAL_MESSAGES[k] === r.message);
      return { ok: false, field, message: r.message };
    },
    async tracker() {
      const { readSetupTracker } = await import("@/lib/setup/tracker");
      return readSetupTracker(db, { ws, nowMs: nowMs(), hasClaudeKey: keyStore ? await keyStore.has() : false });
    },
  };
}

/** The stored verdict for a domain (sending_domains), shaped as the step shows it; null if never checked. */
async function storedVerdict(db: Db, domain: string): Promise<DomainVerdict | null> {
  const { headlineFor } = await import("@/lib/health/domain");
  type S = "pass" | "warn" | "fail" | "unknown" | "na";
  const r = await db.query<{ spf: S; dkim: S; dmarc: S; spf_reason: string | null; dkim_reason: string | null; dmarc_reason: string | null; selector: string | null; signed: string | null }>(
    `select spf, dkim, dmarc, spf_reason, dkim_reason, dmarc_reason, dkim_selector as selector, signing_confirmed_at::text as signed
       from sending_domains where lower(domain) = $1 and checked_at is not null`,
    [domain],
  );
  const row = r.rows[0];
  if (!row) return null;
  const statuses = [row.spf, row.dkim, row.dmarc];
  const fails = statuses.filter((s) => s === "fail" || s === "unknown").length;
  const overall = fails === 0 ? ("passes" as const) : ("needs_fix" as const);
  return {
    domain,
    overall,
    headline: headlineFor(overall, fails),
    fixes: [],
    spf: { status: row.spf, reason: row.spf_reason ?? "" },
    dkim: { status: row.dkim, reason: row.dkim_reason ?? "" },
    dmarc: { status: row.dmarc, reason: row.dmarc_reason ?? "" },
    selector: row.selector,
    signingConfirmed: row.signed !== null,
  };
}

export interface SetupApiOptions {
  /** The signed-in founder's address (the sending address checked in step 8), read when needed. */
  founderEmail?: () => string | null;
  /** This tab's Gmail access (null: not connected here). */
  gmail?: () => GmailAdapter | null;
  /** Connects Gmail on this page (D269), so setup never sends the founder away to Settings. */
  connectGmail?: SendingSetupApi["connectGmail"];
  gmailAddress?: () => string | null;
}

export function createSetupApi(db: Db, ws: string, cfg: E2EConfig | null, keyStore: KeyStore | null = null, opts: SetupApiOptions = {}): SetupApi {
  const founderEmail = (): string | null => opts.founderEmail?.() ?? null;
  const registry = createSetupRegistry();
  registerSetupSteps(registry, db);
  registerStageSteps(registry, db);
  registerStep0(registry, db, { skipped: () => step0Skipped(ws) });
  registerSendingSteps(registry, db, { founderEmail });
  registerBookingStep(registry, db);
  const claudeOffered = keyStore !== null && (!cfg || flags(cfg).claudeStep === true);
  if (claudeOffered) registerClaudeStep(registry, db, { hasKey: () => keyStore.has(), skipped: () => claudeSkipped(ws) });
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
        answers: await readSetupAnswers(db, ws),
        state: await readSetupState(db, ws),
        stage: await readCurrentStage(db, ws),
        claude: claudeOffered ? { masked: await maskedKey(keyStore) } : null,
        step0: (await readCurrentStage(db, ws)) ? await loadStep0View(db, ws) : null,
      };
    },
    ack: () => ackDataNotice(db, ctx),
    connectClaude: async (raw) => {
      if (!keyStore) return { code: "unchecked", saved: false, message: "Still loading. Try again." };
      const { connectKey } = await import("@/lib/ai/connect-key");
      const transport = cfg
        ? await import("./fakes-bridge").then((m) => () => m.fakeAnthropicTransport())
        : (await import("@/lib/ai/transport")).anthropicTransport;
      return connectKey(db, keyStore, ctx, raw, { transport, nowMs, sleep });
    },
    skipClaude: () => skipClaude(ws),
    skipStep0: () => skipStep0(ws),
    readSite: async (url, base, onProgress) => readSite(db, ctx, { url, base, deps: await profilerDeps(db, ws, cfg, keyStore), onProgress }),
    saveText: (text, base) => saveTextDraft(db, ctx, { text, base }),
    confirm: (fields, base, removedFounders) => confirmProfile(db, ctx, { fields, base, removedFounders }),
    pickStage: async (traction) => said(await pickTraction(db, ctx, { traction, idempotencyId: idem("stage") })),
    pickCycle: async (cycle) => said(await pickSalesCycle(db, ctx, { cycle, idempotencyId: idem("cycle") })),
    savePace: async (minutes, weeklyGoal) => said(await savePace(db, ctx, { minutes, weeklyGoal, idempotencyId: idem("pace") })),
    step0: step0Api(db, ws, cfg, keyStore),
    firstValue: createFirstValueApi(db, ws, cfg, keyStore),
    sending: sendingApi(db, ws, cfg, founderEmail, keyStore, opts),
    saveBookingLink: async (url) => {
      const r = await (await import("@/lib/booking/actions")).saveBookingLink(db, ctx, { url, idempotencyId: idem("booking-link") });
      return r.ok ? null : r.message;
    },
  };
}
