# Agent Design Playbook — outbound GTM dashboard
> Serves: R2, R5, R31 · From AG-10 FINDINGS (C#) · L = judgment
> **Build spec (D100, D102):** the buildable version of this research is docs/spec/AGENTS.md. Where they differ, the spec wins.


## Rules
R1 Code first, AI second, agent last: known sequence → fixed workflow; agent only for open-ended research.
R2 Read in parallel, write alone: parallel workers only gather evidence; one writer produces every draft, score, meeting kit.
R3 One orchestrator with skills, not a team of named agents; add a skill only when tool choice or prompt branching breaks; keep skills few and distinct.
R4 Always verify centrally: every parallel output passes the orchestrator's check before anything is written.
R5 No claim without a card: every fact in a draft or kit links to an evidence card (URL, retrieved date, ≤14-word quote, claim). "Unknown" allowed; guessing not.
R6 Clean-context reviewer: separate reviewer sees only draft, cards, rules (+ rule checks); then founder approves.
R7 Founder approves every send. LinkedIn always sent by hand. Nothing scrapes LinkedIn.
R8 Hard stops: never promise discounts, dates, integrations or anything not in the product-facts file; never send or change the calendar without approval.
R9 Few, chunky tools: combine steps, return names not IDs, cap output, errors explain the fix.
R10 Memory outside the model: knowledge base of cards, playbook file, run log; pass references, not pasted text.
R11 Learning proposes, founder disposes: weekly job suggests playbook edits; nothing changes until approved.
R12 Protect the sending domain: small segments (lower bound 100 = L; upper ~1,000 per C24), verified emails only, complaints <0.1% (pause before 0.3%), SPF/DKIM/DMARC (bulk-sender rules applied to all by default), honor unsubscribes.
R13 Evaluate before scaling: 20–50 real cases per job, graded on outcomes; customer-facing steps pass every time over 3 runs.
R14 Explain every run in plain English: what happened, what was found, what's uncertain, the lesson.
R15 Measure the north star with the denominator shown: meetings booked and held per accounts contacted, then opportunities and closes.

## Why
R1 C1, C2, C32 · R2 C6b, C7, C8, C9, C34, C11 · R3 C3, C12, C13, C21, C18 · R4 C10, C11 · R5 C17, C15, C19, C23 · R6 C9, C16, C32 · R7 C29, C24, C25 · R8 C23, C32 · R9 C14 · R10 C15, C17 · R11 C23, L · R12 C28, C24, C26 · R13 C16, C21 · R14 C17, C20, C21, L · R15 C18, C19, L
Cost: ~$0.5–1.5/account model + search (C30, C31, L); real limits = founder review time and domain reputation (C23, C28).

## Architecture
```
 Founder inputs: ICP, product facts, best past messages, approvals
            |
 [ORCHESTRATOR] one agent + skills, plan saved to run log
   1 Find accounts   (WORKFLOW: ICP filters + data vendors)
   2 Find people     (WORKFLOW: vendor waterfall -> agent for gaps)
   3 Verify contacts (DETERMINISTIC: verify API, bounce rules)
   4 Gather evidence (AGENT, parallel READ only)
        worker A / B / C --> evidence cards (<=2k tokens) --> [CITATION CHECK]
            |
 [KNOWLEDGE BASE] cards | accounts | people | playbook | outcomes
   5 Score (LLM fills form -> code scores; "Unknown" ok)
   6 Draft (single WRITER, cites cards)
   7 Quality check (clean-context REVIEWER + rules) --fail--> 6
            |
 ** FOUNDER APPROVAL ** (batch UI: draft | cards | approve/edit/reject + reason)
   --> email send (domain guardrails) | LinkedIn: founder sends by hand
   8 Classify replies (ROUTING) --non-routine--> founder
   --> book meeting (founder confirms) --> 9 Meeting kit (single WRITER over KB + 1 fresh research call)
   10 Learn (WEEKLY BATCH -> proposed playbook edits) --> ** FOUNDER APPROVES **
 [RUN LOG] every step -> plain-English card + weekly pulse; full trace kept
```

## Job-by-job
| Job | Type | Tools | Human review | Eval |
|---|---|---|---|---|
| Find accounts | Workflow + read-only agent | data-vendor search, research_account | Founder approves ICP + segment list | Fit precision on 20–50 founder-labeled accounts |
| Find people | Workflow + agent for gaps | vendor waterfall, find_people, site fetch | Founder can veto | Right role vs hand labels |
| Verify contacts | Deterministic | verification API, bounce history | None | Bounce ≤1% after send (aligned with AG-5 C24 guardrail) |
| Gather evidence | Agent (orchestrator + workers) | research_account, save_card, citation check | Cards shown beside drafts | Card accuracy (code + judge); founder rejection rate |
| Score | Workflow (form + code) | extract_features, scoring code | Founder sees why | Stable over 3 runs; correlation with booked meetings |
| Draft | Single writer | get_cards, get_playbook, write_draft | Approves every send | Judge calibrated to founder edits; edit distance; reply rate |
| Quality check | Evaluator-optimizer | rule checks, reviewer prompt | Before approval | Catches 100% of seeded bad drafts; false-flag rate |
| Classify replies | Routing | classifier, templates | Non-routine → founder | Accuracy on 50 labeled; 0 misrouted interested replies |
| Book meeting | Workflow | availability, booking link | Founder confirms | Booked + held per accounts contacted |
| Meeting kit | Single writer | get_account_kb, 1 research call, write_kit | Founder reads pre-call | Usefulness 1–5; stage progression |
| Learn | Scheduled batch | outcome query, propose_playbook_edit | Founder approves every edit | Reply→meeting change after approved edits (L) |

## Glossary
Workflow: step-by-step recipe, same every time · Agent: AI choosing its own next step toward a goal · Multi-agent: several AIs coordinated by a lead · Orchestrator: the lead AI that plans, delegates, checks · Skill: a saved how-to for one kind of task · Tool: an action the AI may take · Evidence card: one sourced fact (link, date, short quote) · Knowledge base: the dashboard's memory · Context window: what the AI can see at once; overfull → "context rot" · Token: small chunk of text, priced per token · Clean-context reviewer: a second AI that checks without seeing how the draft was made · Eval: test set of real examples · Pass every time over k runs: consistency measure · LLM-as-judge: AI grading AI, checked against your ratings · Run log/trace: record of every step · Hallucination: AI stating false things as true · Spam complaint rate: share marking you as spam (Gmail penalizes ≥0.3%) · SPF/DKIM/DMARC: settings proving mail comes from your domain · Waterfall enrichment: asking providers in turn until one has the contact.
