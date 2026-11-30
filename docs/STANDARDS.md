# Standards
> Purpose: every format, ID, template and procedure in one place · Load: warm (read when creating or changing any record) · Updated: 2026-11-30 · Format: this file

Rule (D35): standardize structure (formats, IDs, templates); keep judgment flexible; keep checklists short.

## §1 Doc header (every file in docs/)
Line 1 `# Title`. Line 2 `> Purpose: … · Load: hot|warm|cold · Updated: YYYY-MM-DD · Format: …`.
Load levels (D33): **hot** = read at every chat start, total ≤2,000 words (INDEX, PROTOCOL, REQUIREMENTS, STATUS). **warm** = read when the task touches it. **cold** = open only for a specific need (private/, research/ sources, archives).

## §2 IDs
M# message · M#.# ask · R# requirement · D# decision/resolution · BP-NN build prompt · AG-N research agent. IDs are never reused or renumbered; superseded items keep their ID.

## §3 Record formats (one table row per record)
- Requirement: `| R# | requirement | source M# | status: active/superseded by R# |`
- Decision: `| D# | date | status: active/superseded by D# | type: decision/resolution | decision | why + key evidence | confidence H/M/L | revisit when | serves R# |`
- Ask: `| M#.# | ask | type | R# | done when | status: done/in-progress/pending/ongoing | output |`
- Message: `## M# — YYYY-MM-DD` then the exact text (private/).
Storage rule (D32): store conclusions + the reason; the reasoning METHOD lives once here (§6) and in skills; process/dead ends are not stored; git history is the archive.

## §4 Ask types (exactly one per ask)
Capture, Research, Verify, Decide, Specify, Build, Test, Outreach, Learn. Lifecycle steps: PROTOCOL.md.

## §5 KPIs
| Area | KPI | Target |
|---|---|---|
| Asks | asks with a status | 100% |
| Capture | messages logged verbatim | 100% |
| Traceability | features → ≥1 R# and D#; R# → ≥1 feature by end of Phase 4 | 100% |
| Evidence | claims with URL, date, tier, n, stated/inferred, confidence | 100% |
| Handoff | new chat restates every R#, 0 contradictions | pass |
| Redirects | Alicia corrections per phase | trending to 0 |
| Build | prompts passing acceptance tests first run | ≥80% (aspirational) |
| Outcome | qualified meetings booked (north star) | target set in Phase 3 (R22) |

## §6 Resolution Loop (uncertainty, disputes, errors)
1 Question + evidence bar → 2 two-to-four hypotheses → 3 evidence for AND against (T1/T2 first) → 4 independent check (fresh agent, or re-run test) → 5 verdict + confidence → 6 stop when bar met or 3 rounds add nothing; act on best-supported option, set revisit trigger → 7 one D# row (type: resolution). Build errors: 3 different approaches, then a fallback that still meets the requirement.

## §7 Evidence protocol
Tiers: T1 official/regulatory/academic/large disclosed data · T2 vendor benchmarks (note bias, n) · T3 practitioners with real numbers, reviews · T4 SEO blogs. Confidence: High = ≥2 independent incl. one T1/T2 · Med = one good source · Low = judgment. Always search counter-evidence; prefer 2025–2026; verify tools still exist and current pricing.

## §8 Reply format (to Alicia)
1 One-line outcome. 2 "Your asks" numbered. 3 Results per ask (tables when comparing). 4 Decisions only she can make, each with a recommendation. 5 Checklist mapping every ask → done/pending. Plain language, short.

## §9 Build prompt format (prompts/BP-NN-name.md)
Use prompts/_TEMPLATE.md. XML-tagged sections with fixed names (Anthropic: consistent tag names): context, objective, scope, steps, acceptance_tests, checks, kpis, on_failure, when_done. Each serves R#/D#, has a recommended /effort, and ends with "Take your time…".

## §10 Research brief + output format (research/AG-N-name/)
BRIEF.md: serves R#, questions, required tiers, counter-evidence to seek, done-when, output format. FINDINGS.md: conclusions first, then claims table (§7 fields). SOURCES.md. AUDIT.md by an agent that never saw the reasoning. Every brief reserves ~20% for off-brief exploration; FINDINGS ends with "Surprises" and "What would change our strategy" (D41). Agent returns ≤300 words + paths (D20).

## §11 Procedural memory (reusable expertise, D39)
Research conclusions that guide repeated work become playbooks in docs/playbooks/ (e.g. WRITING_STANDARD, STAGE_PLAYBOOKS, CLOSING_PLAYBOOK, PM_TRACKER) and, when used often, skills. Each playbook: rules first, then why (evidence), then examples.

## §12 Naming
docs and playbooks: UPPER_SNAKE.md · folders and skills: kebab-case (skill guide) · no README.md inside skill folders; one repo-level README for the public repo.

## §13 Not standardized (on purpose)
How to reason within a step, message wording, research judgment, UI taste. These follow the evidence, not a template.
