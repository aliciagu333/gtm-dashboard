# AG-18 Design principles: simple, transparent, proactive, customizable agent product
> Serves: R29, R30 · Run: 2026-12-01 · Calls: 39/40 · Builds on AG-14 (HAX/PAIR, digest/real-time, undo, review health) and AG-15 (Today/sidebar, approval fatigue). L = judgment. Note: written before D84; where it says "approve every send", our rule is now "approve each account's sequence once + every reply" (D84).
Personas: A pre-PMF technical · B seed · C operator · D non-technical solo · E enterprise/regulated · F agency · G sales hire · H viewer.

## Conclusions
1. **Transparency = a map of decision points, not a log** [C1–C3, C20; Med]. List every place a background agent chooses (account, person, fact, angle, follow-up timing). Pattern by impact × reversibility: auto + log / confirm + undo / review trail / intent preview. Routine steps go to a collapsed log; opaque progress logs overwhelmed users (31-person study). All; D most; E needs full trail.
2. **Status text names the item and the rule** ("Checking 14 accounts against your no-competitors rule"), never just "Researching…"; checklists for multi-step jobs; failures item by item with the failing tool and retry plan [C2, C3; Med–Low]. A, D, E.
3. **Proactivity must be steerable, visible jobs** [C9–C12; Med]. OpenAI retired Pulse (daily inferred cards) for user-defined scheduled tasks, citing personalised, action-oriented, steerable. In a 65-person study the aggressive proactive variant fell to 47% preference vs 80–90%. For us (L): every proactive behaviour traces to a visible "watch" job the founder can pause/edit/delete; batched into Today, not pings. D, B most.
4. **Three bands: stay quiet / ask / act** [C4–C6]. Horvitz: two thresholds on expected utility; focus raises the bar; unanswered offers withdraw. For us (L): act silently on reversible research; one-tap question card when unsure (ICP, person, fact); never act on sends; questions expire.
5. **Unrequested help has a psychological cost** [C13; Med]. Two vignette studies (n=761, 571): unrequested AI help raised threat to competence/autonomy and lowered stated willingness to use (intentions, not behaviour); offering ≈ doing. For us (L): frame output as work the founder ordered; no corrective tone. A, E likely most sensitive.
6. **Interruptions cost ~10–16 minutes** [C7, C8; Med]: 8–9.5 min to return to the task, 11–16.5 min to restore state (27 people, 2 weeks); ~27% of breaks >2 h. Show "where you left off" (L). Supports AG-14 digest-first.
7. **<5% change defaults; experts far more** [C14–C16; weak]. Settings = expert tier (A, C, E, F); onboarding answers generate defaults for D, B; plain-language steering produces visible, editable rules (L; C15 hidden memory erodes trust).
8. **Autonomy is a dial, rising with experience** [C17–C19; High* for C18–C19, Med overall]. Personas: A, C most; D least (L). Five roles Operator→Observer. Claude Code full auto-approve ~20% (<50 sessions) → >40% (750 sessions); experienced users interrupt more (~5%→9% of turns). Anthropic: oversight = able to step in when it matters, not approving everything. For us (L): send approval stays at D84 level; non-send stages can move per-item → per-batch → auto + log after a track record, always reversible.
9. **Approve the plan, then the items** [C20, C21; Med–Low]. Magentic-UI co-planning valued; users wanted approvals only for critical decisions; action guards by irreversibility; SUS 74.6 (n=12); a simulated user holding side information that included a human-written plan raised completion 30.3%→51.9% vs fully autonomous (some answer leakage). For us (L): weekly one-screen plan accepted once — plan acceptance never approves sends; each account's sequence and every reply are still approved. Personas: all; G/H see the plan read-only (L).
10. **Pre-disclose limits; partial failure is normal** [C22–C24; Med–Low]. Personas: all, E most (L). Driving-sim (n=47): advance info on malfunction causes prevented the trust drop; starting trust not lowered; a second take-over caused lasting decline. For us (L): "what I get wrong" card; repeated same-type errors trigger a visible fix.
11. **IA: Today task-based (verbs), Accounts object-based (nouns), Meetings time-based** [C25; Low, L]. Every Today card links to its object; nothing lives only on Today.
12. **Measure ease before building** [C26–C29; Med]. Correct first click 87% vs 46% success (Bailey); websites 78% vs 70%; navigation-only tree tests 80% vs 14% (Sauro). Personas: all incl. G and H (L). UX-Lite C ≈ 77–79.7; 80 a reasonable target; SUS mean 68; agent products SUS 69–91. Targets (L): UX-Lite ≥80 at beta; ≥80% correct first clicks on 10 core tasks.

## Claims table
| C# | Claim | Source | Date | Tier | n | Stated/Inferred | Conf |
|---|---|---|---|---|---|---|---|
| C1 | Map agent decision nodes; pattern by reversibility × impact | S1 | 2026-04-07 | T3 | method | Stated | Med |
| C2 | Patterns: living breadcrumb, checklist, collapsed log, item-level partial success, name failing tool + retry, "show work" audit | S2 | 2026-05-13 | T3 | qualitative | Stated | Med–Low |
| C3 | Progress logs overwhelmed users; opaque failures hurt recovery; 14/31 hit errors; users wanted varied proactivity and mid-task control | S3 | 2025-09 | T1 preprint | 102 products; 31 users | Stated | Med |
| C4 | Expected utility → nothing / dialog / act; thresholds rise when focused | S5 | 1999 | T1 | theory + system | Stated | Med (foundational, one source) |
| C5 | LookOut timed offers to dwell time, learnable delay, withdrew after confidence-scaled wait | S5 | 1999 | T1 | system | Stated | Med |
| C6 | 12 mixed-initiative factors incl. precision scaled to uncertainty, cheap invoke/cancel | S5 | 1999 | T1 | — | Stated | Med (echoed by HAX, AG-14 S1–S3) |
| C7 | After alerts: 8–9.5 min to return, 11–16.5 min to restore state; ~27% >2 h | S7 | 2007 | T1 | 27 people, 2 wks | Stated | Med |
| C8 | Suggest saving task context, replaying recent actions | S7 | 2007 | T1 | same | Stated | Med |
| C9 | OpenAI retired Pulse (announced 2026-06-17) for user-defined scheduled tasks; usefulness when personalised, action-oriented, steerable | S12, S11 | 2026-06-18 | T1 + T3 | — | Stated | High (retirement, 2 sources); Med (reasons) |
| C10 | Pulse (retired; help page now shows a retirement notice): it ran overnight research, showed daily cards deleted unless saved, Curate + thumbs; integrations opt-in | S11 | accessed 2026-12-01 | T1 | — | Stated | High* |
| C11 | Proactive suggestions +12–18% test pass vs chat; 90%/80% preferred moderate variants vs 47% persistent | S4 | 2024-10 | T1 preprint | 65 | Stated | Med |
| C12 | Persistent variant: more expansions, fewer copies (n.s.) | S4 | same | T1 | 65 | Stated | Low |
| C13 | Unrequested help raised self-threat (2.76 vs 2.10); threat lowered adoption; offering ≈ providing | S17 | 2025-09 | T1 preprint | 761 + 571 | Stated | Med |
| C14 | <5% of Word users changed any of 150+ settings; developers/designers ~40%+ | S6 | 2011 | T3 | "several hundred" | Stated | Low–Med |
| C15 | ChatGPT memory influencing outputs unexpectedly (Apr 2025) cited as trust erosion | S2 | 2026-05-13 | T3 | anecdote | Stated | Low |
| C16 | Implicit-history learning +7.6% simulated UX; authors recommend user control | S20 | 2026-02-06 | T1 preprint | simulated | Stated | Low |
| C17 | Autonomy is a design choice; five roles; Approver = contacted only for blockers and consequential approvals | S9 | 2025-07-28 | T1 | conceptual | Stated | Med |
| C18 | Claude Code full auto-approve ~20% (<50 sessions) → >40% (750); interrupts ~5% → ~9% of turns | S8 | 2026-02-18 | T1 vendor-own data | ~500k sessions | Stated | High* |
| C19 | On complex tasks agent paused >2× as often as humans interrupted; oversight = able to step in | S8 | same | T1 | same | Stated | High* |
| C20 | Magentic-UI: editable plan → accept; action guards by irreversibility; status shows sessions needing input | S16 | 2025-07 | T1 preprint | system | Stated | Med |
| C21 | Magentic-UI: SUS 74.6; 75% easy; 41.7% would use frequently; approvals wanted only for critical decisions; simulated user with side info incl. a human plan 30.3%→51.9% vs autonomous (some leakage) | S16 | 2025-07 | T1 | 12 users | Stated | Med–Low |
| C22 | Advance info about malfunction causes prevented trust drop; starting trust not lowered | S19 | 2020 | T1 | 47 | Stated | Med–Low |
| C23 | Trust dipped after first malfunction, recovered; second take-over caused lasting decline | S19 | 2020 | T1 | 31 + 47 | Stated | Med |
| C24 | Automation ladder (suggest → act if approved → act unless vetoed → act then inform…); monitoring-only operators handle failures worst; plain-word status | S10 | c. 2016 | T1/T2 review | review | Stated | Med (one source; classic model) |
| C25 | Object-focused navigation argued as default; untested | S15 | 2012 | T3 | none | Stated | Low |
| C26 | Correct first click 87% vs 46% success | S18 | 2013/2017 | T2/T3 | not reported | Stated | Med |
| C27 | Websites 78% vs 70% (750 users); navigation-only 80% vs 14% (>1,000 users) | S18 | 2013/2017 | T2 | 750; >1,000 | Stated | Med (one author/article) |
| C28 | UX-Lite curved grades C 77.0–79.7, B 81.3–83.0, A 85.3–87.3; SUS mean 68 | S13 | 2025-04-30 | T2 | 13,768 | Stated | High* (scale authors as rule-setter; source notes 80 may be high for some products) |
| C29 | Agent products SUS: Operator slide task 69.2, Manus 90.6 | S3 | 2025-09 | T1 | 31 | Stated | Med |
| C30 | Microsoft: agents mostly invisible, surface only when relevant; background activity reviewable; status always visible | S14 | 2025-04-11 | T1 vendor | — | Stated | Med |

## Exploration
- The most visible proactive-feed product was pulled (C9): Today = queue of decisions + results of jobs the founder set up, not an AI feed; "watch" jobs as first-class objects (L).
- Experienced users interrupt more (C18): don't read falling intervention as success (L).
- Agent questions scale with difficulty (C19): "agent asks" as a Today card type with a daily cap (L).

## Surprises
Offering help was no less threatening than doing it (C13). Pre-disclosed failure didn't lower starting trust (C22). Only 41.7% would use a well-rated agent frequently (C21).

## What would change our strategy
Founders wanting an inferred feed; D users not recognising plain-language rules; first-click success on Today <80%; evidence that batch approval of non-send steps raises errors.

## Unanswered / weak
No direct evidence on task vs object navigation for agent products; no real-user study of plain-language agent configuration; settings-change rate from one old blog; no evidence fetched on calendar/card views or "inbox zero" homes; interruption data from 2007. Not covered: notification batching beyond AG-14 C29; NN/g agent articles; second trust-dynamics source (captcha).
