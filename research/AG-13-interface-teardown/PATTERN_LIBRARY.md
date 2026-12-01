# AG-13 Pattern library (described in our own words; no proprietary designs copied)
> Serves: R2, R29, R30, R33 · Source claims: FINDINGS.md C1–C36 · Revised 2026-12-01 after AUDIT.md (fixes 1, 4, 9–13)

Each screen has 2–3 patterns with pros/cons, a pick, and notes per archetype from PERSONAS.md:
A pre-PMF technical founder · B seed founder · C GTM operator · D non-technical solo founder · E enterprise/regulated seller · F agency · G first sales hire · H read-only viewer.
Picks and persona notes marked (L) are judgment backed by the cited claims; anything with no citation is L only. Project rule everywhere: the founder (or an Owner/Admin they name) approves every send; LinkedIn is sent by hand.

## 1. Navigation
- **P1 Left sidebar: work areas on top, objects below, personal favorites** (Attio, C1–C3). Pros: scales to many objects; daily work one click away. Cons: can grow long.
- **P2 Command menu + keyboard jumps** (Attio Cmd+K, Linear G→T; C2, C5). Pros: fast for daily users. Cons: hard to discover; pair with a "?" shortcut sheet.
- **P3 Top tabs only.** Pros: simple, familiar to non-technical users. Cons: cramped at 6+ areas (L).
- **Pick (L):** P1 + P2. Order: Today · Replies · Accounts · Pipeline · Meetings · Lessons · Settings.
- Persona notes (L): A lives in P2 (keyboard-first). D needs visible labels and never relies on shortcuts; show a "?" hint once. F needs a client/workspace switcher at the top (no claim; L only — AG-14 rule 34 covers it). G sees only their own work by default. E needs Audit log reachable from Settings. H sees Pipeline, Meetings (read-only) and Lessons.

## 2. Review queue (daily ≤20 min) *(Routing superseded by D80/D81.)*
- **P1 Triage list with number-key verdicts and snooze-until-activity** (Linear, C4). Pros: fast, one decision per item. Cons: no prioritisation by itself.
- **P2 AI pre-sorted buckets: approval recommended / review recommended / rejection recommended** (Ramp, C13–C14). Pros: attention goes where the AI is unsure. Cons: reviewers may rubber-stamp the top bucket (C18, C19; AG-14 C13).
- **P3 Batched review with a progress bar and one submit** (GitHub, C16–C17). Pros: shows how much is left; fits a time budget. Cons: batching can encourage speed over care.
- **Pick (L):** P2 for ordering + P1 keys + P3 progress bar. Every send is still approved item by item; no bucket auto-sends. Track edit rate and time per review (AG-14 rule 12). Spot-checks are untested (L).
- Persona notes (L): A/B approve their own sends. C and F can approve under rules set by the Owner. G's sends route to the founder for approval (no evidence for named-approver routing; L only). D needs plain verdict labels ("Send", "Fix", "Skip") over jargon. E needs each decision logged with who, when, and which rule version (Ramp C14). H sees no queue.

## 3. Account page
- **P1 Record page: summary header, related people, activity timeline** (Attio, C27). Pros: one place for history. Cons: slow to scan across many accounts.
- **P2 Table row with AI-filled fields, each carrying its reasoning** (Clay C11; HubSpot queue columns C12). Pros: scannable, sortable. Cons: dense; reasoning hidden in cells.
- **Pick (L):** P2 for the list, P1 for detail. The header answers "why now / why them / best person", each line linked to evidence.
- Persona notes (L): D needs the header in plain sentences, not field codes. E needs data-source and sharing level visible (Attio C28). F sees accounts per client workspace only. H sees the header and timeline, not raw AI reasoning or drafts (Ramp C15).

## 4. Evidence card
- **P1 Claim + rationale + cited source + date + history of updates** (Ramp activity feed, C14). Pros: auditable. Cons: longer card.
- **P2 Reasoning attached to each field** (Clay, C11). Pros: compact. Cons: easy to skip; reasoning can raise over-trust (AG-14 C7–C9).
- **Pick (L):** P1, one line of claim + source snippet + age, with an update trail. Thumbs up/down feeds learning. Reasoning on demand (AG-14 rules 1, 6).
- Persona notes (L): E needs the update trail kept for audit. H sees claim + source, not thumbs controls.

## 5. Draft review
- **P1 Inline edit + regenerate one / regenerate all** (HubSpot, C12). Pros: fast fixes. Cons: regenerate-all invites skimming.
- **P2 Private drafts + suggested edits, submitted together** (GitHub, C16). Pros: considered review. Cons: extra submit step.
- **P3 Autonomy dial: human approves everything → autopilot that pauses when unsure** (Instantly C6; Ramp C14). Pros: scales later. Cons: autopilot conflicts with our founder-approves rule, so only the human-approval end is used.
- **Pick (L):** P1 with human approval always. Each draft shows which evidence and which messaging rule it used. Re-generating clears approval (C17). LinkedIn: copy button plus "mark sent".
- Cost note: Instantly bills drafts never sent (C10). Draft only after the evidence gate.
- Persona notes (L): D needs a short "why this wording" line. G's approved drafts go to the founder before send. E needs approval history exportable.

## 6. Reply triage
- **P1 Unified inbox with category labels and an AI reply agent; escalations to Slack** (Instantly, C6–C7). Pros: one place. Cons: overload when volume grows (no counts found).
- **P2 Split inbox by priority** (Superhuman C8, Linear C9). Pros: urgent first. Cons: items can hide in lower splits.
- **Pick (L):** P2 split by intent (meeting request / interested / objection / OOO / no), each with an AI draft that still needs approval.
- Persona notes (L): F hides chosen reply categories from clients (Smartlead, C32). G handles replies on assigned accounts only. H sees counts, not message bodies.

## 7. Meeting kit
- **P1 Pre-meeting sections + post-meeting next steps/outcome** (HubSpot, C23). Pros: proven structure. Cons: empty for first calls.
- **P2 Deal-stage playbook view: talk track, questions, objections + proof, the ask, per stage** (AG-11 MEETING_KIT_SPEC / CLOSING_PLAYBOOK; L for layout). Pros: tells the founder what to say. Cons: generic if account evidence is thin.
- **Pick (L):** P1 + P2 combined: attendees · why they took the meeting · pain points with suggested handling · talk track · questions · objections + proof · the ask / next step · after: outcome + follow-up draft. Design the "no history yet" state for first calls.
- Persona notes (L): A/B/D want a one-screen "say this" summary. E needs procurement/security objection packs. G needs coaching notes visible. H sees the agenda and outcome, not talk tracks or AI suggestions.

## 8. Pipeline
- **P1 Board by stage; cards turn red after a per-stage idle limit** (Pipedrive, C20–C21). Pros: obvious at a glance. Cons: false positives on future-scheduled activity.
- **P2 Named risk warnings you can switch on or off** (Gong, C22). Pros: explainable. Cons: more settings.
- **Pick (L):** P1 board + P2 named reasons (our own list, not Gong's). Count scheduled meetings as activity. Every drag has a "Move to stage" menu (AG-14 rule 27).
- Persona notes (L): B and G need owner filter. F sees per client. H sees the board read-only with stage counts and named risks.

## 9. Lessons / insights
- **P1 Report per variant with a sample-size floor and a gap-size rule** (lemlist, C25–C26). Pros: guards against noise. Cons: permanent winner choice is risky.
- **P2 Weekly digest of "what changed and why" with Keep / Undo per learned rule** (AG-14 rules 13–14, 38; L). Pros: low effort, reversible. Cons: less browsable.
- **Pick (L):** P2 as the default with P1 detail behind it. Every lesson shows n, period, metric definition and a three-state verdict; nothing auto-applied below the floor; lessons can be undone. The "digest over dashboard" choice is Low-evidence (C33 themes, C34 T4).
- Persona notes (L): C wants the detail view. D wants the digest only. E needs lesson history. H sees lessons read-only.

## 10. Onboarding
- **P1 Connect email/calendar → auto-build records → choose sharing level** (Attio, C27–C28). Pros: quick for CRM use. Cons: cold-outbound targets are mostly not in the founder's inbox, so this seeds little (audit).
- **P2 Empty states that report status, teach in place, give a direct action incl. sample data** (NN/g, C29). Pros: value before connecting. Cons: sample data must be clearly labelled.
- **P3 ICP-first start: describe who you sell to → see 3 ranked, evidenced accounts** (DESIGN_BRIEF first value; L). Pros: matches the product's first value. Cons: needs good research speed.
- **Pick (L, untested):** P2 sample workspace → P3 ICP-first → connect email/calendar only when a screen needs it (sending, meetings).
- Persona notes (L): D needs the sample workspace and plain prompts. A may skip the sample. E needs data-use explanation and sharing level up front. F sets up one client workspace at a time. G and H join by invite into an existing workspace.

## 11. Settings, roles, agencies
- **P1 Separate permissions, scoped** (HubSpot C30: View all/team/owned; Edit, Delete, Merge, Communicate all/team/owned/none). Pros: precise. Cons: complex for small teams.
- **P2 Per-client portal with isolated campaigns** (Smartlead C32; company name set at client creation, white-label not confirmed). Pros: agency-ready. Cons: extra workspace management.
- **P3 AI recommendations visible only to chosen roles** (Ramp C15). Pros: keeps raw AI out of clients' view. Cons: viewers may want the reasoning.
- **Pick (L):** a small fixed role set (AG-14 rule 33) built on P1 scopes + P2 + P3. Approval routing per action type.
- Persona notes (L): E needs audit log, rule versions, data retention. F needs client roles. H and clients see outcomes, not raw AI recommendations.
