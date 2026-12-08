/** BP-08 stage variants of the account card (F-S3-19, STAGE_PLAYBOOKS). */
export type StageKey = "pre_seed" | "seed" | "series_a_plus";

export interface VariantInput {
  stage: StageKey;
  regulated: boolean;
  requiredMet: number;
  requiredTotal: number;
  contacts: number;
  tier?: string;
}

export interface CardVariant {
  chips: string[];
  sections: string[];
}

export function cardVariant(v: VariantInput): CardVariant {
  const chips: string[] = [];
  const sections: string[] = [];
  if (v.stage === "pre_seed") {
    chips.push(`Required ${v.requiredMet} of ${v.requiredTotal}`);
    sections.push("What argues against");
  } else if (v.stage === "seed") {
    sections.push("contacts", "proof");
  } else {
    if (v.tier) chips.push(`Tier ${v.tier}`);
    sections.push("contact stack", "buying group");
  }
  if (v.regulated) chips.push("Compliance not verified");
  return { chips, sections };
}
