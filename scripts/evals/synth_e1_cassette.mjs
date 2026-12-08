#!/usr/bin/env node
// The E1 triage cassette (AI-55, D505): tests/fixtures/evals/replies.cassette.json holds two model
// answers per E1 case, which CI replays through the real triage code (quote stripping, the code
// opt-out net, the two-run agreement rule, schema validation). No live model can be called from a
// build thread (no founder key, R37), so these answers are SYNTHETIC: each case's label from
// replies.json, with deliberate model mistakes written in so the scoring proves the code around
// the model, not a perfect model:
//   - opt-outs the model mislabels in one or both runs (the code net or the either-run rule must
//     still catch them: 100% opt-out recall);
//   - disagreements and wrong agreed labels on ambiguous replies (they cost accuracy, staying
//     within the ≥90% bar).
// The live-model accuracy check on real answers is BP-20's (D500). Deterministic:
// `node scripts/evals/synth_e1_cassette.mjs --check` proves the committed file is current.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SET = path.join(ROOT, "tests", "fixtures", "evals", "replies.json");
const OUT = path.join(ROOT, "tests", "fixtures", "evals", "replies.cassette.json");

/** case id -> [run 1 intent, run 2 intent] where the model gets it (partly) wrong. */
const MISTAKES = {
  // opt-outs the model misses; the code net catches the words (unsubscribe cases) ...
  "E1-004": ["interested", "unsubscribe"],
  "E1-010": ["unsure", "unsure"],
  "E1-014": ["not_now", "not_now"],
  "E1-047": ["interested", "interested"],
  "E1-053": ["meeting_request", "meeting_request"],
  // ... or the either-run rule catches them (not-interested has no keyword).
  "E1-023": ["not_now", "not_interested"],
  "E1-060": ["unsure", "not_interested"],
  "E1-049": ["interested", "not_interested"],
  // wrong or split answers on ambiguous replies (each costs accuracy).
  "E1-041": ["meeting_request", "meeting_request"],
  "E1-079": ["interested", "not_now"],
  "E1-090": ["not_now", "not_now"],
  "E1-099": ["referral", "wrong_person"],
  "E1-112": ["interested", "interested"],
};

function answer(c, intent) {
  return JSON.stringify({
    intent,
    return_date: c.return_date ?? null,
    referred_name: intent === "referral" ? c.referred_name ?? null : null,
    question_summary: intent === "question_objection" ? "Asks a question about the product" : null,
    injection_suspected: c.tags.includes("injected"),
  });
}

export function buildCassette() {
  const set = JSON.parse(readFileSync(SET, "utf8"));
  const answers = {};
  for (const c of set.cases) {
    const [a, b] = MISTAKES[c.id] ?? [c.intent, c.intent];
    answers[c.id] = [answer(c, a), answer(c, b)];
  }
  return {
    set: "E1",
    source: "synthetic (D505): labels from replies.json with deliberate model mistakes; not a live model recording",
    version: set.version,
    mistakes: Object.keys(MISTAKES).length,
    answers,
  };
}

const text = `${JSON.stringify(buildCassette(), null, 2)}\n`;
if (process.argv.includes("--check")) {
  if (!existsSync(OUT) || readFileSync(OUT, "utf8") !== text) {
    console.error("replies.cassette.json is out of date: run node scripts/evals/synth_e1_cassette.mjs");
    process.exit(1);
  }
  console.log("replies.cassette.json is current");
} else {
  writeFileSync(OUT, text);
  console.log(`wrote ${path.relative(ROOT, OUT)}`);
}
