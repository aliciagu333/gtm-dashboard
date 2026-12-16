/**
 * First value wiring (client-only, BP-10). Loaded on demand (UI-92). It decides where the run's
 * web and model come from and starts at most one run per workspace at a time:
 *  - e2e (window.__GTM_E2E__ only): the scripted Lane fixture in the browser (src/fakes/first-value-web.ts);
 *  - normal use: BP-03b's research client, BP-03b's source store and the founder's own Claude
 *    key, every call reserved on BP-03d's ledger first (inside runFirstValue).
 * The site read is the one the founder pasted at step 2; with no site (they described it in their
 * own words) or no key yet, first value says so plainly and setup simply continues.
 */
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { E2EConfig } from "./fakes-bridge";
import type { KeyStore } from "@/lib/ai/keystore";
import type { CompanyStage } from "@/lib/contracts/stage-config";
import type { FirstValueAccount, FirstValueView } from "@/lib/first-value/run";
import { readSetupState } from "@/lib/setup/actions";
import { readCurrentStage } from "@/lib/stage/config";
import { nowMs } from "@/lib/clock";
import { founderZone } from "./cost-view";

export type { FirstValueView, FirstValueAccount };

export interface FirstValueE2EFlags {
  firstValue?: "three" | "two" | "blocked";
}

export interface FirstValueApi {
  /** The latest saved run (null before any). */
  load(): Promise<FirstValueView>;
  /** Starts the run unless one exists or is running; resolves with the saved view, or a plain reason it could not start. */
  start(onAccount: (a: FirstValueAccount) => void): Promise<{ ok: true; view: FirstValueView } | { ok: false; message: string }>;
}

const running = new Map<string, Promise<unknown>>();
const ownerCtx = (ws: string): ActionContext => ({ role: "owner", ws, actorId: null });
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export const NO_SITE_MESSAGE =
  "First value reads your website, and you described your company in your own words, so there is nothing to read yet. Continue setup: research starts as soon as it is done.";
export const NO_KEY_MESSAGE = "First value needs your Claude key to read the web. Add it in Settings, or continue setup now: research starts once the key is there.";

export function createFirstValueApi(db: Db, ws: string, cfg: E2EConfig | null, keyStore: KeyStore | null): FirstValueApi {
  const load = async (): Promise<FirstValueView> => (await import("@/lib/first-value/run")).firstValueView(db, { ws });
  return {
    load,
    async start(onAccount) {
      const existing = await load();
      if (existing.run) return { ok: true, view: existing };
      const inFlight = running.get(ws);
      if (inFlight) {
        await inFlight;
        return { ok: true, view: await load() };
      }
      const variant = ((cfg ?? {}) as FirstValueE2EFlags).firstValue;
      const state = await readSetupState(db, ws);
      const stage: CompanyStage = (await readCurrentStage(db, ws)) ?? "seed";
      let siteUrl: string | null = state.profile?.source?.kind === "url" ? state.profile.source.url : null;
      const { runFirstValue } = await import("@/lib/first-value/run");
      let deps: { research: import("@/lib/contracts/research").ResearchClient; sources: import("@/lib/contracts/research").SourceReader; model: import("@/lib/ai/client").Transport };
      if (cfg) {
        const { fakeFirstValueWeb, FAKE_FIRST_VALUE_SITE } = await import("@/fakes/first-value-web");
        siteUrl = FAKE_FIRST_VALUE_SITE;
        const web = fakeFirstValueWeb(variant ?? "three");
        deps = { research: web.research, sources: web.sources, model: web.transport };
      } else {
        if (!siteUrl) return { ok: false, message: NO_SITE_MESSAGE };
        if (!keyStore || !(await keyStore.has())) return { ok: false, message: NO_KEY_MESSAGE };
        const [{ anthropicTransport }, { createResearchClient, ledgerCostDeps }, { createSourceReader }] = await Promise.all([
          import("@/lib/ai/transport"),
          import("@/lib/research/client"),
          import("@/lib/research/store"),
        ]);
        const transport = anthropicTransport(() => keyStore.get());
        const cost = ledgerCostDeps(db, ws, { nowMs, zone: founderZone() });
        deps = { research: createResearchClient({ db, ws, transport, nowMs, sleep, ...cost }), sources: createSourceReader(db, ws), model: transport };
      }
      const p = runFirstValue(db, ownerCtx(ws), {
        siteUrl,
        stage,
        nowMs,
        sleep,
        zone: founderZone(),
        ...deps,
        onAccount,
        idempotencyId: `first_value:${crypto.randomUUID()}`,
      });
      running.set(ws, p);
      try {
        await p;
      } finally {
        running.delete(ws);
      }
      return { ok: true, view: await load() };
    },
  };
}

/** Show first value on Today while it matters: step 2 is confirmed and setup has not reached step 3. */
export async function firstValueDue(db: Db, ws: string): Promise<boolean> {
  const state = await readSetupState(db, ws);
  if (!state.profile?.confirmed_at) return false;
  return (await readCurrentStage(db, ws)) === null;
}
