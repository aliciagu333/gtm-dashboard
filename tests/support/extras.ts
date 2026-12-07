// BP-24 test support (tests-ahead draft): review history seeds (BP-08's review_actions), a draft
// and its approved neighbours, and the E8 likely-edit fixture set (marked `test-fixture`, D574:
// Claude never writes founder labels; the real E8 run is Alicia's, through a needs-alicia issue).
//
// The seeds write the DATA_MODEL §3c tables that BP-07/BP-08 create, by their test names. A
// builder may widen them to the exact columns (D145), never an assertion.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "./db";
import { seedDeck } from "./queue";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const DAY = 86_400_000;
export const T0 = Date.parse("2026-12-21T15:00:00Z");
export const ownerCtx = (ws: string) => ({ role: "owner" as const, ws, actorId: null });

/** BP-08 verdicts: `skip` carries a reason (wrong_fit, bad_timing, already_talking, other). */
export async function seedReviews(
  db: Db,
  rows: Array<{ verdict: "approve" | "edit" | "skip"; reason?: string; seconds?: number; ageDays?: number }>,
) {
  const { ws, ids } = await seedDeck(db, rows.length);
  for (const [i, r] of rows.entries()) {
    await db.query(
      `insert into review_actions (workspace_id, verdict, reason_code, seconds, subject_id, subject_version, created_at)
       values ($1, $2, $3, $4, $5, 1, to_timestamp($6 / 1000.0))`,
      [ws, r.verdict, r.reason ?? null, r.seconds ?? 30, ids[i].stepId, T0 - (r.ageDays ?? 0) * DAY],
    );
  }
  return { ws, ids };
}

/** Set a step's body (message_bodies, BP-07). */
export async function setBody(db: Db, ws: string, stepId: string, body: string) {
  await db.query("delete from message_bodies where step_id = $1", [stepId]);
  await db.query("insert into message_bodies (workspace_id, step_id, subject, body, author, claim_ids) values ($1, $2, 'hello', $3, 'agent', '{}')", [ws, stepId, body]);
}

export interface E8Case {
  id: string;
  draft: string;
  edited: string;
}
export const e8Fixture = (): { label_source: string; cases: E8Case[] } =>
  JSON.parse(readFileSync(path.join(ROOT, "tests", "evals", "E8", "test-fixture.json"), "utf8"));

/**
 * Character positions in `draft` that the founder changed: a plain LCS diff over characters,
 * independent of the product's own diff code. Inserted text is attributed to the draft position
 * it was inserted at.
 */
export function editedPositions(draft: string, edited: string): Set<number> {
  const a = draft;
  const b = edited;
  const n = a.length;
  const m = b.length;
  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = new Set<number>();
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      i++;
      j++;
    } else if (j < m && (i === n || dp[i][j + 1] >= dp[i + 1][j])) {
      out.add(Math.min(i, n - 1));
      j++;
    } else {
      out.add(i);
      i++;
    }
  }
  return out;
}
