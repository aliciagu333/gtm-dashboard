/**
 * The agents BP-30's recording and rehearsal code calls (MeetingAgents), wired to the Meetings
 * page's deps (BP-17): BP-03c's quarantine for a transcript (GC-G2: the raw text goes only there),
 * then the budgeted model on the founder's own key for the outcome prefill and the practice buyer
 * and feedback. With no Claude key (deps null) every call answers null, so nothing is invented.
 * Model text is parsed as JSON and checked by the calling module (recording.ts, rehearsal.ts).
 */
import type { MeetingsDeps } from "./meetings-view";
import type { MeetingAgents } from "@/lib/meetings/recording";

const PREFILL_SYSTEM =
  'You read typed statements from a sales call. Answer only from them. Return JSON: {"qualification": {"problem_with_cost": "known"|"unknown", "budget_range": "known"|"unknown", "timeline": "known"|"unknown", "second_stakeholder": "known"|"unknown", "dated_next_step": "known"|"unknown"}, "next_step": string or null}.';
const BUYER_SYSTEM =
  'You play the buyer in a text practice call. Use only the kit items, the confirmed objections and the stage you are given; never invent facts about a real person. Answer the founder\'s last line as the buyer would. Return JSON: {"reply": string, "kit_item_id": the id of the kit item your reply draws on, or null}.';
const FEEDBACK_SYSTEM =
  'You coach a founder after a text practice call. Give up to 5 short points. Each point must name the id of the kit item it is about. Return JSON: {"points": [{"kit_item_id": string, "text": string}]}.';

function parseJson(text: string | null): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, ""));
  } catch {
    return null;
  }
}

export function meetingAgents(deps: MeetingsDeps | null): MeetingAgents {
  const ask = async (system: string, schemaName: string, input: unknown) => {
    if (!deps) return null;
    const res = await deps.model({ tier: "mid", system, messages: [{ role: "user", content: JSON.stringify(input) }], maxTokens: 1_024, schemaName });
    return res.outcome === "ok" ? parseJson(res.text) : null;
  };
  return {
    async call(agent, input) {
      if (agent === "qx") {
        if (!deps) return { statements: [] };
        const text = String((input as { text?: unknown })?.text ?? "");
        const read = await deps.qx.extract({ kind: "meeting_notes", text, mediaType: "text/plain", url: null });
        if (!read.ok) return { statements: [] };
        // Only the quarantine's typed facts leave it; each reads as what the prospect said.
        return { statements: read.output.facts.map((f) => ({ speaker: "prospect", text: `${f.field}: ${f.value}` })) };
      }
      if (agent === "outcome_prefill") return ask(PREFILL_SYSTEM, "outcome_prefill", input);
      if (agent === "rehearsal_buyer") return ask(BUYER_SYSTEM, "rehearsal_buyer", input);
      return ask(FEEDBACK_SYSTEM, "rehearsal_feedback", input);
    },
  };
}
