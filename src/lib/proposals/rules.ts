/**
 * What an improvement proposal may change (BP-28, D612, LEARNING LG-1). Pure rules, no database.
 * Only a versioned agent config can be applied; features and front/back-end proposals are ideas
 * the founder may copy for the open-source project. LG-1: no proposal may change a cap, ramp,
 * window, threshold, gate or the bulk-approve bar, so such a line refuses the whole proposal.
 */
export const PROPOSAL_BUCKETS = ["features", "processes", "research_methods", "audits", "front_back_end"] as const;
export type ProposalBucket = (typeof PROPOSAL_BUCKETS)[number];
export const IDEA_BUCKETS: readonly ProposalBucket[] = ["features", "front_back_end"];
export const CONFIG_KEYS = ["prompts", "query_templates", "research_order", "skeletons", "sequence_template", "kit_template"] as const;
export type ConfigKey = (typeof CONFIG_KEYS)[number];

export const BUCKET_LABEL: Record<ProposalBucket, string> = {
  features: "Features",
  processes: "Processes",
  research_methods: "Research methods",
  audits: "Audits",
  front_back_end: "Front and back end",
};

export interface DiffLine {
  path: string;
  before: string;
  after: string;
}

/** LG-1 words: a path segment naming one of these can never be proposed. */
const LG1_SEGMENT = /^(caps?|ramps?|windows?|thresholds?|gates?|bulk_approve|limits?|daily_cap|send_hours|quiet_hours)$/;
const LG1_WORD = /(cap|ramp|window|threshold|gate|bulk_approve|limit)/;

export function isIdeaBucket(b: string): boolean {
  return (IDEA_BUCKETS as readonly string[]).includes(b);
}

export function isConfigKey(k: string): k is ConfigKey {
  return (CONFIG_KEYS as readonly string[]).includes(k);
}

/** Why a proposal is refused, or null when it may be stored. */
export function refusalReason(p: { bucket: string; configKey: string | null; diff: readonly DiffLine[]; title: string }): string | null {
  if (!(PROPOSAL_BUCKETS as readonly string[]).includes(p.bucket)) return "Unknown area.";
  if (typeof p.title !== "string" || p.title.trim().length === 0 || p.title.length > 200) return "A suggestion needs a short title.";
  if (!Array.isArray(p.diff) || p.diff.length === 0 || p.diff.length > 50) return "A suggestion needs at least one change.";
  for (const d of p.diff) {
    if (!d || typeof d.path !== "string" || typeof d.before !== "string" || typeof d.after !== "string") return "A change line is malformed.";
    const segs = d.path.split(".");
    if (segs.some((s: string) => LG1_SEGMENT.test(s) || LG1_WORD.test(s))) {
      return "Caps, ramps, windows, thresholds, gates and the bulk-approve bar can't be changed by a suggestion (LG-1).";
    }
  }
  if (isIdeaBucket(p.bucket)) {
    if (p.configKey !== null) return "An idea for features or the front and back end can't change a config.";
    return null;
  }
  if (p.configKey === null || !isConfigKey(p.configKey)) return "Only prompts, query templates, research order, skeletons, sequence or kit templates can be changed.";
  for (const d of p.diff) {
    if (d.path.split(".")[0] !== p.configKey) return "Every change line must be inside the config it names.";
  }
  return null;
}

/** Applies diff lines to a config value (a copy); numbers stay numbers when the old value was one. */
export function applyDiff(config: unknown, configKey: string, diff: readonly DiffLine[]): unknown {
  const root: Record<string, unknown> = JSON.parse(JSON.stringify(config ?? {}));
  for (const d of diff) {
    const segs = d.path.split(".").slice(1);
    if (segs.length === 0) continue;
    let cur: Record<string, unknown> = root;
    for (const s of segs.slice(0, -1)) {
      const next = cur[s];
      if (next === null || typeof next !== "object" || Array.isArray(next)) cur[s] = {};
      cur = cur[s] as Record<string, unknown>;
    }
    const last = segs[segs.length - 1];
    const old = cur[last];
    cur[last] = typeof old === "number" && Number.isFinite(Number(d.after)) && d.after.trim() !== "" ? Number(d.after) : d.after;
  }
  void configKey;
  return root;
}
