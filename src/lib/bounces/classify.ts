/**
 * Bounce reading (GC-C3, EM-02, EM-47, EM-48, D471): parse a delivery report (RFC 3464 DSN, or a
 * legacy bounce with only X-Failed-Recipients), classify it and match it to OUR send. A Gmail
 * "accepted" is never "delivered": a later report downgrades the send. Nothing is ever retried.
 * Pure functions: the untrusted report text is only pattern-matched, never interpreted.
 */

export interface ParsedBounce {
  status: string | null;
  action: string | null;
  originalMessageId: string | null;
  originalRecipient: string | null;
  finalRecipient: string | null;
  failedRecipients: string[];
}

export type BounceKind = "hard" | "soft" | "policy" | "delayed";

export interface BounceClass {
  kind: BounceKind;
  invalidatesAddress: boolean;
  countsAsBounce: boolean;
  retry: false;
}

const MAX_SCAN = 200_000;

function field(text: string, name: string): string | null {
  const m = new RegExp(`^${name}:[ \\t]*(.+)$`, "im").exec(text);
  return m ? m[1].trim() : null;
}

function addr(v: string | null): string | null {
  if (!v) return null;
  const s = v.replace(/^rfc822;\s*/i, "").replace(/[<>]/g, "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+$/.test(s) ? s : null;
}

export function parseBounce(raw: string): ParsedBounce {
  const text = (raw ?? "").slice(0, MAX_SCAN).replace(/\r\n/g, "\n");
  const status = field(text, "Status")?.match(/[245]\.\d{1,3}\.\d{1,3}/)?.[0] ?? null;
  const fallbackStatus = status ?? (/\b(5\.\d{1,3}\.\d{1,3})\b/.exec(text)?.[1] ?? null);
  const action = field(text, "Action")?.toLowerCase() ?? null;
  // The original message's headers are the LAST Message-ID in the report (the report's own comes first).
  const ids = [...text.matchAll(/^Message-ID:[ \t]*(<[^<>\s]+@[^<>\s]+>)/gim)].map((m) => m[1]);
  const failed = (field(text, "X-Failed-Recipients") ?? "")
    .split(/[,\s]+/)
    .map((x) => addr(x))
    .filter((x): x is string => !!x);
  return {
    status: fallbackStatus,
    action,
    originalMessageId: ids.length ? ids[ids.length - 1] : null,
    originalRecipient: addr(field(text, "Original-Recipient")),
    finalRecipient: addr(field(text, "Final-Recipient")),
    failedRecipients: failed,
  };
}

export function classifyBounce(p: ParsedBounce): BounceClass {
  const s = p.status ?? "";
  if (p.action === "delayed" || s.startsWith("4.")) return { kind: "delayed", invalidatesAddress: false, countsAsBounce: false, retry: false };
  if (/^5\.1\./.test(s)) return { kind: "hard", invalidatesAddress: true, countsAsBounce: true, retry: false };
  if (/^5\.7\./.test(s)) return { kind: "policy", invalidatesAddress: false, countsAsBounce: true, retry: false };
  return { kind: "soft", invalidatesAddress: false, countsAsBounce: true, retry: false };
}

/** Stored on sends.bounce_kind: policy counts as soft (D471). */
export function storedKind(k: BounceKind): "hard" | "soft" | null {
  return k === "hard" ? "hard" : k === "delayed" ? null : "soft";
}

export type BounceMatchBy = "message_id" | "original_recipient" | "final_recipient" | "x_failed_recipients";

/** Our Message-ID first, then the original recipient, the final one, then X-Failed-Recipients. */
export function matchBounce(p: ParsedBounce, sends: ReadonlyArray<{ id: string; messageId: string; to: string }>): { sendId: string | null; by: BounceMatchBy | null } {
  if (p.originalMessageId) {
    const s = sends.find((x) => x.messageId === p.originalMessageId);
    if (s) return { sendId: s.id, by: "message_id" };
  }
  const byAddr = (a: string | null) => (a ? sends.find((x) => x.to.toLowerCase() === a) : undefined);
  const o = byAddr(p.originalRecipient);
  if (o) return { sendId: o.id, by: "original_recipient" };
  const f = byAddr(p.finalRecipient);
  if (f) return { sendId: f.id, by: "final_recipient" };
  for (const a of p.failedRecipients) {
    const x = byAddr(a);
    if (x) return { sendId: x.id, by: "x_failed_recipients" };
  }
  return { sendId: null, by: null };
}
