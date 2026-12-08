/**
 * The Viewer's view file (BP-32, F-S8-18, F-S8-05, DB-19). Viewers never get the workspace logs: Drive
 * shares them one file that the Owner's device rebuilds. It is built from an allow-list, so a field
 * added to any record later is left out until someone adds it here on purpose. While redaction is on it
 * holds reasons and counts but no draft or reply body; never an email address or a cost.
 */
export interface ViewerSnapshot {
  accounts: Array<Record<string, unknown>>;
  drafts: Array<Record<string, unknown>>;
  replies: Array<Record<string, unknown>>;
  kits: Array<Record<string, unknown>>;
  people: Array<Record<string, unknown>>;
  costs: Array<Record<string, unknown>>;
}

const pick = (r: Record<string, unknown>, keys: readonly string[]) => {
  const o: Record<string, unknown> = {};
  for (const k of keys) if (r[k] !== undefined) o[k] = r[k];
  return o;
};
const str = (v: unknown) => (typeof v === "string" ? v : undefined);

export function buildViewerView(snap: ViewerSnapshot, o: { redaction: boolean; canReadKits: boolean }) {
  const accounts = snap.accounts.map((a) => ({
    ...pick(a, ["id", "name", "stage"]),
    reasons: Array.isArray(a.reasons) ? a.reasons.filter((x): x is string => typeof x === "string") : [],
  }));
  const drafts = o.redaction
    ? undefined
    : snap.drafts.map((d) => ({ accountId: str(d.accountId), subject: str(d.subject), body: str(d.body) }));
  const replies = o.redaction
    ? undefined
    : snap.replies.map((r) => ({ accountId: str(r.accountId), intent: str(r.intent), body: str(r.body) }));
  const kits = snap.kits.map((k) => (o.canReadKits ? pick(k, ["accountId", "agenda", "outcome", "content"]) : pick(k, ["accountId", "agenda", "outcome"])));
  const counts = {
    drafts: snap.drafts.length,
    replies: snap.replies.length,
    repliesByIntent: snap.replies.reduce<Record<string, number>>((acc, r) => {
      const i = str(r.intent) ?? "other";
      acc[i] = (acc[i] ?? 0) + 1;
      return acc;
    }, {}),
  };
  return {
    redaction: o.redaction,
    accounts,
    counts,
    kits,
    people: snap.people.map((p) => pick(p, ["id", "name"])),
    ...(drafts ? { drafts } : {}),
    ...(replies ? { replies } : {}),
  };
}
