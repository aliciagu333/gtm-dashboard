/**
 * Shared model-client types (BP-03a, AGENTS §1). ModelResult is what every agent sees from
 * callModel: a plain outcome, never a raw provider response, so a refusal, truncation or empty
 * turn can never be mistaken for a success (AI-01, AI-03, AI-04, AI-06).
 */
export type Tier = "small" | "mid" | "large";

export type Outcome = "ok" | "refused" | "truncated" | "empty" | "error";

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  [k: string]: unknown;
}

export interface StopDetails {
  type: string;
  category: string | null;
  explanation?: string;
}

export interface ModelResult {
  outcome: Outcome;
  text: string | null;
  blocks: unknown[];
  stopReason: string | null;
  stopDetails: StopDetails | null;
  usage: Usage;
  model: string;
  requestId: string | null;
  attempts: number;
  costUsd: number;
  errorCode: string | null;
  message: string | null;
  tokenRetries: number;
  toolUseDropped: boolean;
}

export function emptyUsage(): Usage {
  return { input_tokens: 0, output_tokens: 0 };
}
