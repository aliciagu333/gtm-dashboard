/**
 * Operator status flag (GC-I2 operator level, BP-09b, D420/D422). Alicia can pause every
 * founder's sending with a one-line commit to `public/status.json`
 * (`"sending": "off"` plus a plain `message`). There is no server, so the site file is the
 * switch. This is the ONE shared reader: BP-03e's send-session start and the running session
 * (at least every 60 s) use it, and BP-12a's `canSend` calls it first.
 *
 * Fail closed: an "off" flag, a missing file (404), a malformed file and an unreachable site
 * all refuse to send. The request uses cache "no-store" and the service worker (public/sw.js)
 * never answers /status.json from its cache, so a flipped flag is seen on the next check.
 * The google_* fields are for the deploy-time ops check (tooling/ops/google-status.mjs);
 * the app needs only `sending` and `message`.
 */

export const OPERATOR_STATUS_PATH = "/status.json";
/** A check older than this no longer allows sending (a running session re-checks every 60 s). */
export const OPERATOR_RECHECK_MS = 60_000;

/** Shown when the flag can't be read (missing, malformed or unreachable). */
const OPERATOR_UNREACHABLE_MESSAGE = "Sending is paused because the app couldn't check that sending is allowed. Try again in a minute.";
/** Shown when the flag is off and the operator left the message empty. */
const OPERATOR_OFF_MESSAGE = "Sending is paused for now. Try again later.";

export interface OperatorStatus {
  sending: "on" | "off";
  message: string;
  google_consent_status?: string;
  google_users?: number;
  google_verification?: string;
}

export type OperatorCheck =
  | { ok: true; status: OperatorStatus; checkedAtMs: number }
  | { ok: false; reason: "off" | "unreachable"; message: string; checkedAtMs: number };

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Schema check. Anything that is not a valid status is null (and counts as unreachable). */
export function parseOperatorStatus(raw: unknown): OperatorStatus | null {
  if (!isRecord(raw)) return null;
  const { sending, message } = raw;
  if (sending !== "on" && sending !== "off") return null;
  if (typeof message !== "string") return null;
  const out: OperatorStatus = { sending, message };
  if (typeof raw.google_consent_status === "string") out.google_consent_status = raw.google_consent_status;
  if (typeof raw.google_users === "number" && Number.isFinite(raw.google_users)) out.google_users = raw.google_users;
  if (typeof raw.google_verification === "string") out.google_verification = raw.google_verification;
  return out;
}

function defaultFetch(): FetchLike {
  return (url, init) => globalThis.fetch(url, init);
}

/** Read the flag once. Never throws: every failure is a fail-closed check. */
export async function readOperatorStatus(o: { fetch?: FetchLike; nowMs: () => number }): Promise<OperatorCheck> {
  const f = o.fetch ?? defaultFetch();
  let status: OperatorStatus | null = null;
  try {
    const res = await f(OPERATOR_STATUS_PATH, { cache: "no-store", credentials: "omit", headers: { accept: "application/json" } });
    if (res.ok) {
      const text = await res.text();
      try {
        status = parseOperatorStatus(JSON.parse(text));
      } catch {
        status = null;
      }
    }
  } catch {
    status = null;
  }
  const checkedAtMs = o.nowMs();
  if (!status) return { ok: false, reason: "unreachable", message: OPERATOR_UNREACHABLE_MESSAGE, checkedAtMs };
  if (status.sending === "off") {
    return { ok: false, reason: "off", message: status.message.trim() || OPERATOR_OFF_MESSAGE, checkedAtMs };
  }
  return { ok: true, status, checkedAtMs };
}

/** Does this check allow a send now? Only an "on" check from the last 60 s does. */
export function operatorAllows(check: OperatorCheck | null | undefined, nowMs: number): boolean {
  if (!check || !check.ok) return false;
  // A check stamped a moment after `nowMs` (read during the same start) is fresh, not stale.
  return nowMs - check.checkedAtMs <= OPERATOR_RECHECK_MS;
}

/** The plain words to show when a check does not allow sending. */
export function operatorBlockMessage(check: OperatorCheck | null | undefined): string {
  if (check && !check.ok) return check.message;
  return OPERATOR_UNREACHABLE_MESSAGE;
}
