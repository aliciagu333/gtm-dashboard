/**
 * Turn a raw Messages API error response into a plain, typed classification (AGENTS §1,
 * bugs AI-20/AI-71/AI-72). The founder never sees a raw provider error: auth and no-credit
 * stop research with a plain sentence; rate-limit (429) and overload (529) and 5xx are
 * retryable with a backoff; everything else is a non-retryable bad request.
 */
export type ErrorKind =
  | "auth"
  | "no_credit"
  | "rate_limit"
  | "overloaded"
  | "server"
  | "bad_request"
  | "network"
  | "spend_limit";

export interface ClassifiedError {
  kind: ErrorKind;
  retryable: boolean;
  retryAfterMs: number | null;
  message: string;
}

/**
 * Accepts either the client's `{status, headers, body}` shape or a flat provider error object
 * (`{http_status, error, retry_after_seconds}`) — both occur in the tests and in real traffic.
 */
export type RawResponse = Record<string, unknown> & {
  status?: number | null;
  http_status?: number | null;
  headers?: Record<string, string>;
  body?: unknown;
};

const AUTH_MESSAGE = "This key didn't work";
const NO_CREDIT_MESSAGE = "Your Anthropic account has no credit left";
const CREDIT_RE = /credit balance is too low|insufficient.*credit|no credit/i;
/**
 * The founder's own Anthropic spend limit (AI-15/AI-16). A tier/Console cap returns 429 with
 * error.details.error_code "enforced_spend_limit_reached" and no retry-after; a limit the
 * founder set returns 400 "You have reached your specified API usage limits". Both keep
 * failing until access resumes, so they are stops, never retries.
 */
export const SPEND_LIMIT_MESSAGE =
  "Paused: your Anthropic spend limit was reached. Raise it in your Anthropic Console, or wait until it resets. Nothing was retried.";
const SPEND_LIMIT_CODE = "enforced_spend_limit_reached";
const SPEND_LIMIT_RE = /^You have reached your (specified )?(workspace )?API usage limits/i;

function spendLimitCode(body: Record<string, unknown>): string | null {
  const err = body.error;
  if (err && typeof err === "object") {
    const details = (err as { details?: unknown }).details;
    if (details && typeof details === "object") {
      const code = (details as { error_code?: unknown }).error_code;
      if (typeof code === "string") return code;
    }
  }
  return null;
}

function errorText(body: Record<string, unknown>): string {
  const err = body.error;
  if (err && typeof err === "object") {
    const m = (err as { message?: unknown }).message;
    if (typeof m === "string") return m;
  }
  if (typeof body.message === "string") return body.message;
  return "";
}

function retryAfterMs(resp: RawResponse, body: Record<string, unknown>): number | null {
  const secs = resp.retry_after_seconds ?? body.retry_after_seconds;
  if (typeof secs === "number") return secs * 1000;
  const header = resp.headers?.["retry-after"] ?? resp.headers?.["Retry-After"];
  if (header) {
    const n = Number(header);
    if (Number.isFinite(n)) return n * 1000;
  }
  return null;
}

/** Classify a non-2xx (or thrown-network) response into a plain outcome. */
export function classifyError(resp: RawResponse): ClassifiedError {
  const body = (resp.body ?? resp) as Record<string, unknown>;
  const rawStatus = resp.status ?? resp.http_status ?? (body.http_status as number | null | undefined);
  const status = rawStatus === undefined ? null : rawStatus;
  const text = errorText(body);
  const retry = () => retryAfterMs(resp, body);

  if (status === null) {
    return { kind: "network", retryable: true, retryAfterMs: null, message: "The connection dropped. Retrying." };
  }
  if (status === 401 || status === 403) {
    return { kind: "auth", retryable: false, retryAfterMs: null, message: AUTH_MESSAGE };
  }
  if (spendLimitCode(body) === SPEND_LIMIT_CODE || ((status === 400 || status === 429) && SPEND_LIMIT_RE.test(text))) {
    return { kind: "spend_limit", retryable: false, retryAfterMs: null, message: SPEND_LIMIT_MESSAGE };
  }
  if ((status === 400 || status === 402) && CREDIT_RE.test(text)) {
    return { kind: "no_credit", retryable: false, retryAfterMs: null, message: NO_CREDIT_MESSAGE };
  }
  if (status === 429) {
    return { kind: "rate_limit", retryable: true, retryAfterMs: retry(), message: "The API asked us to slow down. Waiting." };
  }
  if (status === 529) {
    return { kind: "overloaded", retryable: true, retryAfterMs: retry(), message: "The API is overloaded. Retrying." };
  }
  if (status >= 500) {
    return { kind: "server", retryable: true, retryAfterMs: retry(), message: "The API had a problem. Retrying." };
  }
  return { kind: "bad_request", retryable: false, retryAfterMs: null, message: text || "The request was rejected." };
}
