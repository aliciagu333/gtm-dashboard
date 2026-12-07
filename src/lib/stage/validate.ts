/**
 * The one validation schema for stage defaults (UI-60): the Settings editors check a field with
 * these before saving, and saveDefaults checks the same edit inside the action wrapper. Pure
 * (no database import), so screens can use it without loading storage.
 */
import { CHANNELS, LOCKED_KEYS, SLIP_KEYS, type SequenceStep } from "./seed";
import type { ActiveConfig } from "./config";

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

export interface CriterionEdit {
  position: number;
  label?: string;
  required?: boolean;
  freshnessDays?: number;
}

export type DefaultsEdit =
  | ({ kind: "criterion" } & CriterionEdit)
  | { kind: "criteria"; items: CriterionEdit[] }
  | { kind: "rule"; key: string; value: number }
  | { kind: "rules"; values: Record<string, number> }
  | { kind: "sequence"; steps: SequenceStep[] };

export const DEFAULTS_MESSAGES = {
  noSetup: "Finish setup first: pick where you are.",
  position: "Pick a criterion from 1 to 10.",
  label: "Write the criterion in a few words.",
  window: "Enter a window of at least 1 day (up to 3650).",
  required: "Choose required or not.",
  locked: "This rule is fixed for every stage and can't be changed.",
  slip: "Stall timings follow your sales cycle. They aren't edited here.",
  unknownRule: "That rule isn't part of this stage.",
  ruleValue: "Enter a number above 0.",
  pctValue: "Enter a number from 0 to 100.",
  noSteps: "Add at least one step.",
  tooManySteps: "Use 12 steps or fewer.",
  stepDay: "Enter a day from 0 to 90.",
  stepOrder: "Put the steps in day order.",
  stepChannel: "Pick email or a LinkedIn step.",
  nothingToUndo: "There's nothing to undo.",
} as const;

export function checkCriterion(e: CriterionEdit): true | string {
  if (!isInt(e.position) || e.position < 1 || e.position > 10) return DEFAULTS_MESSAGES.position;
  if (e.label !== undefined && (typeof e.label !== "string" || e.label.trim().length === 0 || e.label.trim().length > 200))
    return DEFAULTS_MESSAGES.label;
  if (e.required !== undefined && typeof e.required !== "boolean") return DEFAULTS_MESSAGES.required;
  if (e.freshnessDays !== undefined && (!isInt(e.freshnessDays) || e.freshnessDays < 1 || e.freshnessDays > 3650)) return DEFAULTS_MESSAGES.window;
  return true;
}

export function checkRule(cfg: Pick<ActiveConfig, "decisionRules">, key: unknown, value: unknown): true | string {
  if (typeof key !== "string") return DEFAULTS_MESSAGES.unknownRule;
  if (LOCKED_KEYS.includes(key)) return DEFAULTS_MESSAGES.locked;
  if ((SLIP_KEYS as readonly string[]).includes(key)) return DEFAULTS_MESSAGES.slip;
  if (!Object.hasOwn(cfg.decisionRules, key)) return DEFAULTS_MESSAGES.unknownRule;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 100_000) return DEFAULTS_MESSAGES.ruleValue;
  if (key.endsWith("_pct") && value > 100) return DEFAULTS_MESSAGES.pctValue;
  return true;
}

export function checkSteps(steps: unknown): true | string {
  if (!Array.isArray(steps) || steps.length === 0) return DEFAULTS_MESSAGES.noSteps;
  if (steps.length > 12) return DEFAULTS_MESSAGES.tooManySteps;
  let last = -1;
  for (const s of steps as SequenceStep[]) {
    if (!s || !isInt(s.day) || s.day < 0 || s.day > 90) return DEFAULTS_MESSAGES.stepDay;
    if (!(CHANNELS as readonly string[]).includes(s.channel)) return DEFAULTS_MESSAGES.stepChannel;
    if (s.optional !== undefined && typeof s.optional !== "boolean") return DEFAULTS_MESSAGES.stepChannel;
    if (s.day < last) return DEFAULTS_MESSAGES.stepOrder;
    last = s.day;
  }
  return true;
}

export function validateEdit(cfg: Pick<ActiveConfig, "decisionRules"> | null, edit: DefaultsEdit): true | string {
  if (!cfg) return DEFAULTS_MESSAGES.noSetup;
  if (!edit || typeof edit !== "object") return DEFAULTS_MESSAGES.label;
  switch (edit.kind) {
    case "criterion":
      return checkCriterion(edit);
    case "criteria": {
      if (!Array.isArray(edit.items) || edit.items.length === 0) return DEFAULTS_MESSAGES.position;
      for (const e of edit.items) {
        const v = checkCriterion(e);
        if (v !== true) return v;
      }
      return true;
    }
    case "rule":
      return checkRule(cfg, edit.key, edit.value);
    case "rules": {
      const entries = Object.entries(edit.values ?? {});
      if (entries.length === 0) return DEFAULTS_MESSAGES.unknownRule;
      for (const [k, v] of entries) {
        const r = checkRule(cfg, k, v);
        if (r !== true) return r;
      }
      return true;
    }
    case "sequence":
      return checkSteps(edit.steps);
    default:
      return DEFAULTS_MESSAGES.label;
  }
}

