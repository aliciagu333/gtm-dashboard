/**
 * BP-19 screen data: the Today "Last week" card with its north-star tile, and the Accounts
 * Lessons tab and decision-rule prompts (Suggestions). Read-only; the Keep / Undo / act controls
 * call the engine actions (canary.ts, rules.ts) directly. Loaded on demand (UI-92).
 */
import type { Db } from "@/lib/db/open";
import type { StoredEvent } from "@/lib/contracts/events";
import { provider } from "@/lib/contracts/providers";
import { lastWeekCard, RULE_CHOICES, type LastWeekCard, type LessonView } from "@/lib/learning/weekly";
import { accountsContacted, computeNorthStar, northStarSettings, type NorthStar } from "@/lib/learning/north-star";
import { readCurrentStage } from "@/lib/stage/config";

export interface LastWeekView {
  card: LastWeekCard;
  north: NorthStar;
}

async function events(ws: string): Promise<StoredEvent[]> {
  try {
    return await provider("events-append").list(ws);
  } catch {
    return []; // the event log is not there yet: counts stay at 0, never a guessed rate
  }
}

export async function loadLastWeek(db: Db, ws: string, opts: { nowMs: number; tz: string; locale: string; force: boolean }): Promise<LastWeekView> {
  const card = await lastWeekCard(db, ws, opts);
  const settings = await northStarSettings(db, ws);
  const north = computeNorthStar({
    stage: (await readCurrentStage(db, ws)) ?? "seed",
    contacted: await accountsContacted(db, ws),
    events: await events(ws),
    target: settings.target,
    accountCount: settings.accountCount,
    locale: opts.locale,
  });
  return { card, north };
}

export interface LessonsView {
  lessons: LessonView[];
  prompts: LessonView[];
  /** The founder's recorded choice per acted prompt (lesson_decisions). */
  chosen: Record<string, string>;
  /** The buttons per prompt (RULE_CHOICES, else "Got it"). */
  choices: Record<string, string[]>;
}

/** Every lesson the founder can read (newest first) and the decision-rule prompts. */
export async function loadLessons(db: Db, ws: string, opts: { nowMs: number; tz: string; locale: string }): Promise<LessonsView> {
  const card = await lastWeekCard(db, ws, { ...opts, force: true });
  const seen = new Set<string>();
  const lessons = [card.change, ...card.lessons].filter((l): l is LessonView => !!l && !seen.has(l.id) && !!seen.add(l.id));
  const chosen: Record<string, string> = {};
  const ids = card.rulePrompts.filter((p) => p.status === "acted").map((p) => p.id);
  if (ids.length) {
    const r = await db.query<{ lesson_id: string; choice: string | null }>(
      "select lesson_id::text as lesson_id, choice from lesson_decisions where workspace_id = $1 and decision = 'act' and lesson_id::text = any($2::text[])",
      [ws, ids],
    );
    for (const row of r.rows) if (row.choice) chosen[row.lesson_id] = row.choice;
  }
  const choices = Object.fromEntries(card.rulePrompts.map((p) => [p.id, ruleChoices(p.ruleKey)]));
  return { lessons, prompts: card.rulePrompts, chosen, choices };
}

export function ruleChoices(ruleKey: string | null): string[] {
  return (ruleKey && RULE_CHOICES[ruleKey]) || ["Got it"];
}
