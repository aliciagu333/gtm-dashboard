// BP-19 test helpers: a seeded workspace, an Owner context, fake providers and a sample lesson.
import type { Db } from "./db";
import { seedWorkspace } from "./accounts";
import type { ActionContext } from "../../src/lib/db/action";
import { setProviderForTest } from "../../src/lib/contracts/providers";
import { createFakeEventLog, createFakeNotifier } from "./contracts/wave";
import type { LessonProposal } from "../../src/lib/learning/guardrails";

export const OWNER_ID = "u_owner";

/** A seed-stage workspace (step 0 done) and its Owner, with fake event log and notifier. */
export async function learningWorkspace(db: Db, stage: "pre_seed" | "seed" | "series_a_plus" = "seed") {
  const base = await seedWorkspace(db, stage);
  const ctx: ActionContext = { ...base, role: "owner", actorId: OWNER_ID };
  const events = createFakeEventLog();
  const notifier = createFakeNotifier();
  setProviderForTest("events-append", events);
  setProviderForTest("notify-founder", notifier);
  return { ctx, ws: ctx.ws, events, notifier };
}

export function clearLearningProviders(): void {
  setProviderForTest("events-append", undefined);
  setProviderForTest("notify-founder", undefined);
  setProviderForTest("suppression-check", undefined);
}

let n = 0;
/** A clean, applicable proposal ("Directional", one structured change, no locked field). */
export function sampleProposal(over: Partial<LessonProposal> = {}): LessonProposal {
  n += 1;
  return {
    week: "2026-W49",
    kind: "change",
    statement: "Shorter first emails: 3 meetings from 60 accounts vs 1 from 58 before",
    metric: "meetings_per_100",
    n: 118,
    events: 4,
    periodStart: "2026-11-30T00:00:00.000Z",
    periodEnd: "2026-12-07T00:00:00.000Z",
    evidence: { probBetter: 0.93, perArmMin: 58, preRegistered: false, replicated: false },
    isJudgment: false,
    bucket: `first_email_length_${n}`,
    change: { field: "first_email_length", from: "long", to: "short" },
    proposedBy: "agent:learning",
    sources: ["gmail"],
    ...over,
  };
}
