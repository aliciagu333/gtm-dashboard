/**
 * "Compare with a similar approved draft" (BP-24, F-S3-16): finds the approved draft closest to
 * this one (word overlap) and shows what differs, word by word. No match above the threshold
 * means no control (D577). Reads BP-07's drafts once they exist; nothing before.
 */
import type { Db } from "../db/open";

export type DiffPart = { op: "same" | "add" | "del"; text: string };

const tokens = (s: string): string[] => s.split(/(\s+)/).filter((t) => t.length > 0);
const words = (s: string): Set<string> => new Set(s.toLowerCase().match(/[a-z0-9']+/g) ?? []);

/** Jaccard overlap of the two drafts' words, 0..1. */
export function similarity(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  if (x.size === 0 || y.size === 0) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both);
}

export const SIMILAR_THRESHOLD = 0.5;

/** Word-level diff from `from` (the approved draft) to `to` (this draft). */
export function wordDiff(from: string, to: string): DiffPart[] {
  const a = tokens(from);
  const b = tokens(to);
  const n = a.length;
  const m = b.length;
  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: DiffPart[] = [];
  const push = (op: DiffPart["op"], text: string) => {
    const last = out[out.length - 1];
    if (last && last.op === op) last.text += text;
    else out.push({ op, text });
  };
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      push("same", a[i]);
      i++;
      j++;
    } else if (j < m && (i === n || dp[i][j + 1] >= dp[i + 1][j])) {
      push("add", b[j]);
      j++;
    } else {
      push("del", a[i]);
      i++;
    }
  }
  return out;
}

async function hasDrafts(db: Db): Promise<boolean> {
  const r = await db.query<{ a: string | null; b: string | null }>(
    "select to_regclass('public.message_bodies')::text as a, to_regclass('public.sequences')::text as b",
  );
  return r.rows[0].a !== null && r.rows[0].b !== null;
}

/** The most similar approved draft's diff for a step, or null when there is none. */
export async function similarApprovedDiff(db: Db, ws: string, opts: { stepId: string }): Promise<{ approvedStepId: string; parts: DiffPart[] } | null> {
  if (!(await hasDrafts(db))) return null;
  const latest = `select distinct on (mb.step_id) mb.step_id, mb.body from message_bodies mb where mb.workspace_id = $1 and mb.step_id is not null order by mb.step_id, mb.version desc, mb.created_at desc`;
  const own = await db.query<{ body: string }>(`select body from (${latest}) b where b.step_id = $2`, [ws, opts.stepId]);
  if (own.rows.length === 0) return null;
  const approved = await db.query<{ step_id: string; body: string }>(
    `select b.step_id, b.body from (${latest}) b
       join sequence_steps st on st.id = b.step_id
       join sequences s on s.id = st.sequence_id
      where s.status in ('approved','active','ended') and b.step_id <> $2`,
    [ws, opts.stepId],
  );
  let best: { step_id: string; body: string; score: number } | null = null;
  for (const r of approved.rows) {
    const score = similarity(own.rows[0].body, r.body);
    if (score >= SIMILAR_THRESHOLD && (!best || score > best.score)) best = { ...r, score };
  }
  return best ? { approvedStepId: best.step_id, parts: wordDiff(best.body, own.rows[0].body) } : null;
}
