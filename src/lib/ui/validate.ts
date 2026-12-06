/**
 * One shared validation module (UI-60): the client and server (here, any caller) use the
 * exact same schema, so a verdict can never diverge. The server is authoritative.
 */
import { z } from "zod";

export const SHORT_TEXT_MAX = 280;

export const shortTextSchema = z.string().min(1).max(SHORT_TEXT_MAX);

export interface Verdict {
  ok: boolean;
  code?: "empty" | "too_long";
}

export function validateShortText(input: string): Verdict {
  const r = shortTextSchema.safeParse(input);
  if (r.success) return { ok: true };
  return { ok: false, code: input.length < 1 ? "empty" : "too_long" };
}
