// Contract CT-W/reply-intents (D203): triaged replies BP-15 stores (src/lib/replies/read.ts).
// Read by BP-19 (positive human replies only, LG-2) and BP-26 (not-now, OOO delegate, referral).
import type { ReplyIntent } from "./enums";

export interface TriagedReply {
  replyId: string;
  accountId: string | null;
  personId: string | null;
  intent: ReplyIntent;
  /** Decided by code from headers (EM-36), never by the model. */
  human: boolean;
  receivedAt: string;
}

export interface ReplyIntentReader {
  since(ws: string, fromIso: string): Promise<TriagedReply[]>;
}

/** Intents that count as a positive human reply for learning (LG-2). */
export const POSITIVE_INTENTS: readonly ReplyIntent[] = ["meeting_request", "interested", "question_objection", "referral"];
