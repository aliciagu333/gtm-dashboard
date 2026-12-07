/**
 * The reusable "AI can be wrong on facts" note (F-S1-07). BP-08 places it in the queue.
 */
import { AI_WRONG_NOTE } from "@/lib/setup/agent-card";

export function AiWrongNote() {
  return (
    <p className="note wrap" role="note">
      {AI_WRONG_NOTE}
    </p>
  );
}
