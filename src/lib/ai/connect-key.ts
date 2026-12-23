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
  /** True when the pasted key is now the saved key. */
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

export const CONNECT_KEY_MESSAGES = {
  shape: "That doesn't look like an API key. It should start with sk-ant-api.",
  refused: "That key didn't work: Anthropic refused it. Copy it again, or create a new one.",
  noCredit: "Your key is saved, but its account has no credit yet. Claim your plan's monthly credits, then test again.",
} as const;

export async function connectKey(db: Db, store: KeyStore, ctx: ActionContext, pasted: string, deps: ConnectKeyDeps): Promise<ConnectKeyResult> {
  const raw = pasted.trim();
  if (!isAnthropicKeyShape(raw) || NOT_AN_API_KEY.test(raw)) return { code: "invalid", saved: false, message: CONNECT_KEY_MESSAGES.shape };
  const save = async (code: ConnectKeyCode, message: string): Promise<ConnectKeyResult> => {
    const r = await saveKey(db, store, ctx, raw);
    return r.ok ? { code, saved: true, message } : { code: "forbidden", saved: false, message: r.message };
  };
  // Only the Owner may use a key at all; the action wrapper refuses anyone else and writes nothing.
  if (ctx.role !== "owner") return save("forbidden", "");

  const res = await callModel(
    { tier: "small", messages: [{ role: "user", content: "ping" }], maxTokens: 16 },
    { transport: deps.transport(() => raw), nowMs: deps.nowMs, sleep: deps.sleep },
  );
  if (res.errorCode === "auth") return { code: "refused", saved: false, message: CONNECT_KEY_MESSAGES.refused };
  if (res.errorCode === "no_credit") return save("no_credit", CONNECT_KEY_MESSAGES.noCredit);
  // Any answer at all (even a cut-off one) means Anthropic accepted the key.
  if (res.outcome !== "error") return save("ok", "Key works.");
  return save("unchecked", `Your key is saved, but we couldn't test it: ${res.message ?? "the request failed."}`);
}
