/**
 * Evidence strength (F-S2-07, SCREENS_SPEC §4): a word computed from how many independent
 * sources back the evidence, never a number. Strong = 2 or more, Some = 1, None = 0. Each word
 * comes with what the founder can do about it.
 */
export type StrengthWord = "Strong" | "Some" | "None";

export interface EvidenceStrength {
  word: StrengthWord;
  todo: string;
}

export function evidenceStrength(independentSources: number): EvidenceStrength {
  const n = Number.isFinite(independentSources) ? Math.max(0, Math.trunc(independentSources)) : 0;
  if (n >= 2) return { word: "Strong", todo: "Two separate sources agree. You can rely on this." };
  if (n === 1) return { word: "Some", todo: "One source backs this. Check it before you lean on it." };
  return { word: "None", todo: "Nothing backs this yet. Research the account again or add what you know." };
}
