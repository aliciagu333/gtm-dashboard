/**
 * Guardrails are always on (F-S9-01, D622, R37). This is the one place a self-hoster could look
 * for a switch, and there is none: every guardrail is on in the default config, and
 * readGuardrailConfig ignores environment variables and config keys that try to turn one off.
 * tooling/checks/guardrail-flags.mjs fails the build if code or config plants such a flag.
 */
export const GUARDRAIL_DEFAULTS = Object.freeze({
  owner_approval: true,
  suppression: true,
  daily_cap: true,
  opt_out_footer: true,
  reply_stop: true,
  kill_switch: true,
  untrusted_text_quarantine: true,
  spending_cap: true,
} as const);

export type Guardrails = { readonly [K in keyof typeof GUARDRAIL_DEFAULTS]: true };

/** The guardrails in force. Inputs are read only to be ignored: nothing turns one off. */
export function readGuardrailConfig(_input: { env?: Record<string, string | undefined>; config?: unknown } = {}): Guardrails {
  return { ...GUARDRAIL_DEFAULTS };
}
