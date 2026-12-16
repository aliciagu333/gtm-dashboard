// Contracts wave CT-W (D203): the provider registry. A consumer prompt calls `provider(name)`
// instead of importing its provider's real module, so it builds, tests and merges before that
// provider exists. Until the home prompt registers its real module (one `provide(...)` line in
// src/lib/contracts/providers-real.ts), every call gets the NOT_BUILT default below, which
// fails closed: nothing is approved, nothing can send, everyone counts as suppressed, no legal
// identity, no draft input. So a consumer merged early can never send, approve or draft by
// accident (BR-10, CC-20). Never weaken a default: tests/unit/contracts/providers.test.ts.
// Two wiring rules for home prompts: (1) code that runs in the database worker (approval,
// canSend) gets its own registry, so call registerRealProviders() in the worker entry too, or
// the worker stays on the fail-closed defaults; (2) notify-founder and events-append throw while
// not built, so a safety path (pause, opt-out) makes its state change first and notifies after,
// catching the error, never letting a notification failure undo the safety action.
import type { ApprovalsReader } from "./approvals";
import type { SendGate } from "./send-gate";
import type { LegalIdentityReader } from "./legal-identity";
import type { FounderNotifier } from "./notify";
import type { EventLog } from "./events";
import type { DraftInputReader, ProofPolicy } from "./draft-input";
import type { MeetingsReader } from "./meetings";
import type { DealsReader } from "./deals";
import type { ReplyIntentReader } from "./replies";
import type { LearningCanary } from "./learning-canary";
import type { SuppressionChecker, Suppressor } from "./suppression";
import type { RestoreHold } from "./restore-hold";

export interface ProviderMap {
  "approvals-read": ApprovalsReader;
  "send-gate": SendGate;
  "legal-identity-read": LegalIdentityReader;
  "notify-founder": FounderNotifier;
  "events-append": EventLog;
  "draft-input": DraftInputReader;
  "proof-policy": ProofPolicy;
  "meetings-read": MeetingsReader;
  "deals-read": DealsReader;
  "reply-intents": ReplyIntentReader;
  "learning-canary": LearningCanary;
  "suppression-check": SuppressionChecker;
  "suppression-write": Suppressor;
  "restore-hold": RestoreHold;
}
export type ProviderName = keyof ProviderMap;

/** Thrown by a NOT_BUILT write: the caller shows a plain message and changes nothing. */
export class NotBuiltError extends Error {
  constructor(readonly provider: ProviderName) {
    super(`This part isn't built yet (${provider})`);
    this.name = "NotBuiltError";
  }
}

const notBuilt = (p: ProviderName) => (): never => {
  throw new NotBuiltError(p);
};

export const NOT_BUILT: { readonly [K in ProviderName]: ProviderMap[K] } = {
  "approvals-read": { live: async () => null, coversCurrentContent: async () => false },
  "send-gate": {
    canSend: async () => ({ ok: false, check: "operator", reason: "Sending isn't set up yet", unknown: true }),
    capLeftToday: async () => 0,
  },
  "legal-identity-read": {
    current: async () => null,
    missing: async () => ["sender name", "company name", "postal address", "privacy link", "reply-to address"],
  },
  "notify-founder": { notify: async () => notBuilt("notify-founder")(), unread: async () => [], markRead: async () => undefined },
  "events-append": { append: async () => notBuilt("events-append")(), list: async () => [] },
  "draft-input": { forAccount: async () => null },
  "proof-policy": { allows: () => false },
  "meetings-read": { between: async () => [], forAccount: async () => [] },
  "deals-read": { open: async () => [], forAccount: async () => [] },
  "reply-intents": { since: async () => [] },
  "learning-canary": {
    start: async () => notBuilt("learning-canary")(),
    share: async () => 0,
    shouldRollback: () => true,
    rollback: async () => undefined,
  },
  "suppression-check": { isSuppressed: async () => true },
  "suppression-write": { suppress: async () => notBuilt("suppression-write")() },
  // Held until BP-13 says otherwise: a restore never re-opens sending by itself (DB-101).
  "restore-hold": { onRestored: async () => undefined, active: async () => true, catchUp: async () => ({ cleared: false }) },
};

const registered: Partial<{ [K in ProviderName]: ProviderMap[K] }> = {};

/** Registers the real module. Once per provider: a second registration is a wiring bug. */
export function provide<K extends ProviderName>(name: K, impl: ProviderMap[K]): void {
  if (registered[name] !== undefined) throw new Error(`provider ${name} is already registered`);
  registered[name] = impl;
}

/** The registered real module, or the fail-closed NOT_BUILT default. */
export function provider<K extends ProviderName>(name: K): ProviderMap[K] {
  return (registered[name] ?? NOT_BUILT[name]) as ProviderMap[K];
}

export function isProvided(name: ProviderName): boolean {
  return registered[name] !== undefined;
}

/** Tests only: put a fake in place, or clear every registration. */
export function setProviderForTest<K extends ProviderName>(name: K, impl: ProviderMap[K] | undefined): void {
  if (impl === undefined) delete registered[name];
  else registered[name] = impl;
}
export function resetProvidersForTest(): void {
  for (const k of Object.keys(registered) as ProviderName[]) delete registered[k];
}
