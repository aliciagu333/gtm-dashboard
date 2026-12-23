/**
 * Check a pasted Anthropic key, then keep it (D265). Used by setup's "Connect Claude" step and by
 * Settings. One tiny model call runs with the pasted key BEFORE it is stored, so a key Anthropic
 * refuses never replaces a working one. A real key whose account has no credit is kept: it starts
 * working as soon as the founder claims their plan's monthly credits.
 */
import type { ActionContext } from "../db/action";
import type { Db } from "../db/open";
import { callModel, type Transport } from "./client";
import { saveKey } from "./key-actions";
import { isAnthropicKeyShape, type KeyStore } from "./keystore";

export type ConnectKeyCode = "ok" | "no_credit" | "refused" | "unchecked" | "invalid" | "forbidden";

export interface ConnectKeyResult {
  code: ConnectKeyCode;
  /** True when the key that was tested is the saved key. */
  saved: boolean;
  message: string;
}

export interface ConnectKeyDeps {
  /** Builds the transport that sends the given key. */
  transport: (getKey: () => string) => Transport;
  nowMs: () => number;
  sleep: (ms: number) => Promise<void>;
}

/** Claude sign-in tokens and admin keys start like an API key but may not be used here. */
const NOT_AN_API_KEY = /^sk-ant-(oat|ort|sid|admin)/;

const TEST_TIMEOUT_MS = 20_000;

export const CONNECT_KEY_MESSAGES = {
  shape: "That doesn't look like an API key. It should start with sk-ant-api.",
  owner: "Only the workspace Owner can connect Claude.",
  refused: "That key didn't work: Anthropic refused it. Copy it again, or create a new one.",
  savedRefused: "Your saved key no longer works: Anthropic refused it. Paste a new one.",
  scope: "That key covers a whole organization. Create one with its scope set to a single workspace, such as Default.",
  noCredit: "Your key is saved, but it has no credit yet. Claim your credits for the same organization, or add funds, then test again.",
  unchecked: "Your key is saved, but we couldn't test it just now. Test it again in a minute.",
} as const;

/** `pasted` may be empty: then the saved key is tested again and nothing is stored (D267). */
export async function connectKey(db: Db, store: KeyStore, ctx: ActionContext, pasted: string, deps: ConnectKeyDeps): Promise<ConnectKeyResult> {
  // Only the Owner may use a key at all, so anyone else is refused before the key is read or sent.
  if (ctx.role !== "owner") return { code: "forbidden", saved: false, message: CONNECT_KEY_MESSAGES.owner };
  const fresh = pasted.trim();
  const raw = fresh || (await store.get()) || "";
  if (!isAnthropicKeyShape(raw) || NOT_AN_API_KEY.test(raw)) return { code: "invalid", saved: false, message: CONNECT_KEY_MESSAGES.shape };
  const keep = async (code: ConnectKeyCode, message: string): Promise<ConnectKeyResult> => {
    if (!fresh) return { code, saved: true, message };
    const r = await saveKey(db, store, ctx, raw);
    return r.ok ? { code, saved: true, message } : { code: "forbidden", saved: false, message: r.message };
  };

  const res = await callModel(
    { tier: "small", messages: [{ role: "user", content: "ping" }], maxTokens: 16 },
    // The founder is watching, so one try with a short limit instead of silent retries.
    { transport: deps.transport(() => raw), nowMs: deps.nowMs, sleep: deps.sleep, maxAttempts: 1, defaultTimeoutMs: TEST_TIMEOUT_MS },
  );
  if (res.errorCode === "auth") {
    return { code: "refused", saved: !fresh, message: fresh ? CONNECT_KEY_MESSAGES.refused : CONNECT_KEY_MESSAGES.savedRefused };
  }
  // A key scoped to the whole organization needs a workspace header on every request; we send none.
  if (res.errorCode === "bad_request" && /anthropic-workspace-id/i.test(res.message ?? "")) {
    return { code: "refused", saved: !fresh, message: CONNECT_KEY_MESSAGES.scope };
  }
  if (res.errorCode === "no_credit") return keep("no_credit", CONNECT_KEY_MESSAGES.noCredit);
  // Any answer at all (even a cut-off one) means Anthropic accepted the key.
  if (res.outcome !== "error") return keep("ok", "Key works.");
  // The spending-limit text already says what to do; the others only describe a retry.
  return keep("unchecked", res.errorCode === "spend_limit" && res.message ? `Your key is saved. ${res.message}` : CONNECT_KEY_MESSAGES.unchecked);
}
