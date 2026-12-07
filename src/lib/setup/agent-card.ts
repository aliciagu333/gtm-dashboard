/**
 * First-run card "What the agent does / never does" (F-S1-07) and the reusable "AI can be
 * wrong on facts" note that BP-08 places in the queue. Plain words, founder as "you".
 */
export const AGENT_CARD = {
  title: "What the agent does",
  does: [
    "Finds companies that match your criteria, with a dated source for each fact.",
    "Drafts emails and LinkedIn messages in your voice for you to review.",
    "Prepares a short brief before each meeting.",
  ],
  never: [
    "Never sends an email without your approval.",
    "Never sends on LinkedIn: you press Send yourself.",
    "Never uses data taken from LinkedIn.",
  ],
} as const;

export const AI_WRONG_NOTE = "AI can be wrong on facts. Check the source before you approve.";
