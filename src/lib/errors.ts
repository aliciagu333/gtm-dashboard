/**
 * Safe error mapping (SEC-44, A10:2025). Nothing shown to a person — in an error
 * page, a toast, or a log that could be shared — ever contains the raw error
 * message, a stack trace, a file path, SQL, or a secret. Callers get a generic
 * message plus a short correlation id they can quote. Full detail stays only in
 * the developer console of the person's own browser (never serialized anywhere).
 */
import { nowMs } from "./clock";

export interface SafeError {
  id: string;
  message: string;
}

export const GENERIC_ERROR_MESSAGE =
  "Something went wrong. Nothing was sent or changed. Please try again.";

/** A short, non-sensitive id to correlate a user report with a console log. */
export function newCorrelationId(): string {
  const t = nowMs().toString(36);
  const r = Math.random().toString(36).slice(2, 8);
  return `err_${t}_${r}`;
}

/**
 * Map any thrown value to a SafeError. The original value is deliberately not
 * read for display; it must never leak into the returned message.
 */
export function toSafeError(_err: unknown): SafeError {
  return { id: newCorrelationId(), message: GENERIC_ERROR_MESSAGE };
}
