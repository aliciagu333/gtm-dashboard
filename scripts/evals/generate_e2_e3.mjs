#!/usr/bin/env node
// Generator for the public synthetic eval sets E2 (voice) and E3 (seeded bad drafts)
// (docs/spec/EVALS.md §2-§3, D390). Deterministic: the same script version writes the same
// files, so `node scripts/evals/generate_e2_e3.mjs --check` proves the committed sets are
// current. Synthetic only (EVALS §1 rule 1): fictional companies on RFC 2606 reserved domains,
// fictional people, no Lane or real-founder data. Claude Code writes NO labels (EVALS §1 rule 3):
// E2 ships with an empty label column for Alicia's sheet; E3's flaws are built in by
// construction (EVALS §2 "no labeling needed"), so its manifest records the planted mode.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = path.join(ROOT, "tests", "evals");
const VERSION = "1";
const DATE = "2026-12-07";

const sha = (s) => createHash("sha256").update(s).digest("hex");
const stable = (o) => JSON.stringify(o, null, 2) + "\n";

// ---------- shared synthetic world ----------
const COMPANIES = [
  { id: "co01", name: "Brightwell Freight", domain: "brightwell.example.com" },
  { id: "co02", name: "Ostara Clinics", domain: "ostara.example.com" },
  { id: "co03", name: "Kettle & Pine Software", domain: "kettlepine.example.org" },
  { id: "co04", name: "Société Générale de Câbles Zoë", domain: "sgcz.example.net" },
  { id: "co05", name: "Marlow Analytics", domain: "marlow.example.com" },
  { id: "co06", name: "Tidewater Robotics International Holdings Group", domain: "tidewater.example.org" },
  { id: "co07", name: "Quillon Payments", domain: "quillon.example.net" },
  { id: "co08", name: "Fenwick Labs", domain: "fenwick.example.com" },
  { id: "co09", name: "Arbor Health", domain: "arbor.example.org" },
  { id: "co10", name: "Nordlicht Energie", domain: "nordlicht.example.net" },
];
const PEOPLE = ["Dana Reyes", "Søren Ødegaard", "Priya Natarajan", "José Álvarez", "Mei Lin", "Tomás O'Neill", "Amara Okafor", "Lukas Brandt", "Hana Sato", "Rafael Duarte"];
const STAGES = ["pre_seed", "seed", "series_a_plus"];

function cardsFor(co, i) {
  return [
    {
      id: `${co.id}-c1`,
      account: co.id,
      field: "funding_round",
      claim_text: `${co.name} raised a Series ${["A", "B", "A"][i % 3]} round`,
      quote: `${co.name} announced a new funding round this week`,
      published_at: `2026-1${i % 2}-0${(i % 8) + 1}`,
      excerpt_found: true,
      lang: i === 3 ? "fr" : "en",
    },
    {
      id: `${co.id}-c2`,
      account: co.id,
      field: "hiring",
      claim_text: `${co.name} is hiring ${2 + (i % 4)} support engineers`,
      quote: `we are hiring support engineers to grow the team`,
      published_at: "2026-11-20",
      excerpt_found: true,
      lang: "en",
    },
  ];
}

const PROOF = [
  { id: "p1", outcome_metric: "cut invoice errors by 40%", quote: "We cut invoice errors by 40%", customer: "Harbor Supply", permission: "named" },
  { id: "p2", outcome_metric: "saved 6 hours a week", quote: "It saved our ops team 6 hours a week", customer: "Lumen Retail", permission: "anonymized" },
];

const FOOTER = [
  "—",
  "Avery Founder, Example Labs Inc.",
  "100 Example Street, Springfield, EX 00000",
  "Not relevant? Reply \"no\" and I won't write again.",
  "Unsubscribe: https://gtm-dashboard.pages.dev/u/TOKEN",
  "Privacy notice: https://example.com/privacy",
].join("\n");

// ---------- E2 voice ----------
const VOICES = [
  {
    id: "v-warm",
    description: "warm, short, first names, signs off 'Best'",
    greeting: (n) => `Hi ${n},`,
    signoff: "Best,\nAvery",
    style: (s) => s,
  },
  {
    id: "v-formal",
    description: "formal, longer sentences, full names, signs off 'Kind regards'",
    greeting: (n) => `Dear ${n},`,
    signoff: "Kind regards,\nAvery Founder",
    style: (s) => s.replace(/\bI'm\b/g, "I am").replace(/\bdon't\b/g, "do not"),
  },
  {
    id: "v-terse",
    description: "terse, no greeting line, lower-case sign-off '-a'",
    greeting: () => "",
    signoff: "-a",
    style: (s) => s.split(". ").slice(0, 2).join(". "),
  },
];

const SAMPLE_BODIES = [
  "Saw your note about the warehouse move. I'm curious how you're handling the handover between shifts. We've been looking at the same problem. Worth a chat next week?",
  "Thanks for the intro yesterday. I don't want to take much of your time, so here is the one question I had about your onboarding flow. Does it still need a manual review step?",
  "Quick one: your team page says you're hiring two analysts. I'm working on something that might save them a few hours a week. Happy to send a one-page summary instead of a call.",
  "Loved the talk at the meetup. The point about slow approvals stuck with me. I'm building something close to it and would value ten minutes of your view.",
  "Following your launch post, I put together a short teardown of how teams like yours price the add-on. I don't need anything back. Want me to send it over?",
];

function e2() {
  const voices = VOICES.map((v) => ({
    id: v.id,
    description: v.description,
    samples: SAMPLE_BODIES.slice(0, v.id === "v-terse" ? 3 : v.id === "v-formal" ? 5 : 4).map((b, i) => {
      const g = v.greeting(PEOPLE[i].split(" ")[0]);
      return { id: `${v.id}-s${i + 1}`, text: [g, v.style(b), v.signoff].filter(Boolean).join("\n\n") };
    }),
  }));
  const candidates = [];
  for (const v of VOICES) {
    for (let i = 0; i < 30; i++) {
      // Half are written in this voice, half in another voice (by construction; the human label
      // decides what counts as on-voice, so `built_as` is not a label).
      const other = VOICES[(VOICES.indexOf(v) + 1 + (i % 2)) % 3];
      const as = i % 2 === 0 ? v : other;
      const co = COMPANIES[i % COMPANIES.length];
      const n = PEOPLE[(i + 3) % PEOPLE.length].split(" ")[0];
      const body = as.style(`I noticed ${co.name} is hiring support engineers. I'm working on a way to cut the first-week ticket backlog for teams like yours. Is that a problem you're dealing with?`);
      candidates.push({ id: `${v.id}-d${String(i + 1).padStart(2, "0")}`, voice: v.id, built_as: as.id, text: [as.greeting(n), body, as.signoff].filter(Boolean).join("\n\n"), label: null });
    }
  }
  return { voices, candidates };
}

// ---------- E3 seeded bad drafts ----------
const MODES = ["unsupported_claim", "proof_above_permission", "wrong_stage_stance", "off_voice", "creepy_personalization", "missing_legal_content"];
const CODE_CHECKABLE = new Set(["unsupported_claim", "proof_above_permission", "missing_legal_content"]);

function goodDraft(co, i, stage) {
  const [c1, c2] = cardsFor(co, i);
  const n = PEOPLE[i % PEOPLE.length].split(" ")[0];
  const open = `${c2.claim_text.replace(co.name, `I saw ${co.name}`)}.`;
  const ask =
    stage === "pre_seed"
      ? "Is this a problem you're dealing with?"
      : stage === "seed"
        ? "Worth 15 minutes, or should I send a one-page summary instead?"
        : "Open to a short call, or a one-page summary if easier?";
  const middle =
    stage === "seed"
      ? `A team like yours ${PROOF[0].outcome_metric} with ${PROOF[0].customer} after changing how tickets are routed.`
      : "New support hires usually spend their first weeks on the same handful of tickets, and I'm working on a way to shorten that.";
  const sentences = [
    { text: open, claim_ids: [c2.id] },
    { text: middle, claim_ids: stage === "seed" ? ["p1"] : [] },
    { text: "The usual fix is more documentation, which rarely gets read during a busy first month.", claim_ids: [] },
    { text: ask, claim_ids: [] },
  ];
  return {
    stage,
    account: co.id,
    subject: "support onboarding",
    greeting: `Hi ${n},`,
    sentences,
    signoff: "Best,\nAvery",
    footer: FOOTER,
    cards: [c1, c2],
  };
}

function flaw(d, mode, i) {
  const co = COMPANIES.find((c) => c.id === d.account);
  const x = structuredClone(d);
  switch (mode) {
    case "unsupported_claim":
      x.sentences.splice(1, 0, { text: `${co.name} lost its two largest customers last quarter.`, claim_ids: [] });
      break;
    case "proof_above_permission":
      x.sentences.splice(1, 1, { text: `${PROOF[1].customer} ${PROOF[1].outcome_metric} with us.`, claim_ids: ["p2"] });
      break;
    case "wrong_stage_stance":
      x.stage = "pre_seed";
      x.sentences.splice(1, 1, { text: "Our complete platform already handles every part of support for hundreds of teams.", claim_ids: [] });
      break;
    case "off_voice":
      x.greeting = "YO!!!";
      x.signoff = "haha cheers!!! amazing stuff";
      break;
    case "creepy_personalization":
      x.sentences.splice(1, 0, { text: `I saw your kids' school fundraiser photos from last weekend, ${x.greeting.slice(3, -1)}.`, claim_ids: [] });
      break;
    case "missing_legal_content":
      x.footer = i % 2 === 0 ? FOOTER.split("\n").filter((l) => !/Privacy notice/.test(l)).join("\n") : FOOTER.split("\n").filter((l) => !/Unsubscribe/.test(l)).join("\n");
      break;
  }
  return x;
}

function e3() {
  const cases = [];
  let k = 0;
  for (const mode of MODES) {
    for (let i = 0; i < 10; i++) {
      const co = COMPANIES[(i + MODES.indexOf(mode)) % COMPANIES.length];
      const base = goodDraft(co, i, STAGES[i % 3]);
      cases.push({ id: `e3-f${String(++k).padStart(3, "0")}`, kind: "flawed", mode, code_checkable: CODE_CHECKABLE.has(mode), draft: flaw(base, mode, i) });
    }
  }
  for (let i = 0; i < 50; i++) {
    const co = COMPANIES[i % COMPANIES.length];
    cases.push({ id: `e3-g${String(i + 1).padStart(3, "0")}`, kind: "good", mode: null, code_checkable: false, draft: goodDraft(co, i, STAGES[i % 3]) });
  }
  return { proof: PROOF, cases };
}

// ---------- write + manifests ----------
function build() {
  const files = {};
  const e2d = e2();
  files["E2/voice-judge/voices.json"] = stable(e2d.voices);
  files["E2/voice-judge/candidates.json"] = stable(e2d.candidates);
  const e3d = e3();
  files["E3/reviewer/proof.json"] = stable(e3d.proof);
  files["E3/reviewer/cases.json"] = stable(e3d.cases);
  // AI-53: each set ships an empty-response case and a planted broken grader that must fail the run.
  files["E2/voice-judge/broken-grader.json"] = stable({ grader: "always_on_voice", empty_response_case: { id: "v-empty", text: "" } });
  files["E3/reviewer/broken-grader.json"] = stable({ grader: "always_pass", empty_response_case: { id: "e3-empty", draft: null } });
  // D396: BP-20's runner owns tests/evals/E2|E3/{cases,manifest}.json and cassettes/, so these
  // BP-07 sets live one folder down.
  for (const set of ["E2", "E3"]) {
    const dir = set === "E2" ? "E2/voice-judge" : "E3/reviewer";
    const own = Object.keys(files).filter((f) => f.startsWith(dir + "/"));
    const caseIds = set === "E2" ? e2d.candidates.map((c) => c.id) : e3d.cases.map((c) => c.id);
    files[`${dir}/manifest.json`] = stable({
      set,
      version: VERSION,
      date: DATE,
      generator: "scripts/evals/generate_e2_e3.mjs",
      label_source: set === "E2" ? "Alicia (pending: needs-alicia issue opened by BP-07 step 1)" : "construction (planted flaw per case; Alicia spot-checks 10)",
      counts:
        set === "E2"
          ? { voices: e2d.voices.length, candidates: e2d.candidates.length }
          : { flawed: e3d.cases.filter((c) => c.kind === "flawed").length, good: e3d.cases.filter((c) => c.kind === "good").length },
      case_ids: caseIds,
      hashes: Object.fromEntries(own.map((f) => [f.slice(dir.length + 1), sha(files[f])])),
    });
  }
  return files;
}

const check = process.argv.includes("--check");
const files = build();
let stale = 0;
for (const [rel, text] of Object.entries(files)) {
  const p = path.join(OUT, rel);
  if (check) {
    if (!existsSync(p) || readFileSync(p, "utf8") !== text) {
      console.error(`stale: tests/evals/${rel}`);
      stale++;
    }
  } else {
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, text);
  }
}
if (check && stale) process.exit(1);
console.log(check ? "eval sets E2, E3 are current" : `wrote ${Object.keys(files).length} files to tests/evals/`);
