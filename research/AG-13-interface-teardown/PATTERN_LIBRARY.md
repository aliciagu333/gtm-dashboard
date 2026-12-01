# AG-13 Pattern library (described in our own words; no proprietary designs copied)
> Serves: R2, R29, R30, R33 · Source claims: FINDINGS.md C1–C36

Personas used: Founder (F), Operator (O), Agency (A), Sales hire (S), Viewer (V). PERSONAS.md defines 8 archetypes (A–H); the agent was given these 5 roles, so per-archetype notes for A, B, D and E (founder sub-types) are folded under "Founder" and must be expanded in P4b.
Recommendations marked (L) are judgment backed by the cited claims.

## 1. Navigation
- **P1 Left sidebar: work areas on top, objects below, personal favorites** (Attio, C1–C3). Pros: scales to many objects and keeps daily work one click away. Cons: can grow long.
- **P2 Command menu + keyboard jumps** (Attio Cmd+K, Linear G→T; C2, C5). Pros: fast for daily users. Cons: hard to discover, so pair with a "?" shortcut sheet.
- **P3 Top tabs only.** Pros: simple. Cons: cramped once there are 6+ areas (L).
- **Pick:** P1 + P2. Order: Today · Replies · Accounts · Pipeline · Meetings · Lessons · Settings. (L)
- Persona notes: Agency needs a client/workspace switcher at the top (like Attio's workspace name menu). Viewer sees only Pipeline + Lessons.

## 2. Review queue (daily ≤20 min)
- **P1 Triage list with number-key verdicts and snooze-until-activity** (Linear, C4).
- **P2 AI pre-sorted buckets: ready / needs review / reject** (Ramp, C13–C14). Pros: humans spend time where the AI is unsure. Cons: reviewers may rubber-stamp the "ready" bucket (C18–C19).
- **P3 Batched review with a progress bar and one submit** (GitHub, C16–C17).
- **Pick:** P2 for ordering + P1 keys + P3 progress bar. Add hidden spot-checks in the "ready" bucket and track the edit rate. (L)
- Persona notes: Founder approves sends. Operator/Agency can approve under rules. Sales hire's sends route to the founder for approval (HubSpot turns approvals on per tool, C31).

## 3. Account page
- **P1 Record page: summary header, related people, activity timeline** (Attio, auto-linked People↔Company, relationship strength; C27).
- **P2 Table row with AI-filled fields, each field carrying its reasoning** (Clay, C11; HubSpot queue columns: signals, reasons to reach out, last contacted, C12).
- **Pick:** P2 for the list view, P1 for detail. The header answers "why now / why them / best person", each line linked to evidence. (L)

## 4. Evidence card
- **P1 Claim + rationale + cited source + version/date + history of updates** (Ramp activity feed, C14).
- **P2 Reasoning attached to each field** (Clay, C11).
- **Pick:** P1: one line of claim, the source link, how old it is, and an "updated when new info arrived" trail. Thumbs up/down on each card feeds learning. (L)
- Cons: showing reasoning may increase trust in wrong answers. Consider showing it on demand. (L, open question)

## 5. Draft review
- **P1 Inline edit + regenerate one / regenerate all, then start** (HubSpot, C12).
- **P2 Private drafts + suggested edits, submitted together** (GitHub, C16).
- **P3 Autonomy dial: human approves everything → autopilot that pauses when unsure** (Instantly, C6; Ramp thresholds, C14).
- **Pick:** P1 + P3, default to human approval. Each draft shows which evidence and which messaging rule it used. Re-generating clears the approval. LinkedIn: copy button plus "mark sent". (L)
- Cost note: drafts are billed even when not sent (C10, C12). Draft only after the evidence gate.

## 6. Reply triage
- **P1 Unified inbox with category labels and an AI reply agent; escalations also to Slack** (Instantly, C6–C7).
- **P2 Split inbox / Priority vs Other tabs** (Superhuman C8, Linear C9).
- **Pick:** P2 split by intent (meeting request / interested / objection / OOO / no), with an AI draft attached. Escalate to Slack, but attachments need the full view. (L)
- Persona notes: Agency hides chosen reply categories from clients (Smartlead, C32).

## 7. Meeting kit
- **P1 Pre-meeting sections + post-meeting next steps/outcome** (HubSpot, C23).
- **Pick:** P1 extended by deal stage: attendees · why they took the meeting · pain points with suggested handling · talk track · questions · objections + proof · the ask / next step · after the meeting: outcome + follow-up draft. Design the "no history yet" state for first calls. (L)

## 8. Pipeline
- **P1 Board by stage, cards turn red after an idle limit set per stage** (Pipedrive, C20–C21).
- **P2 Named risk warnings you can switch on or off** (Gong, C22).
- **Pick:** P1 board + P2 named reasons on cards. Count scheduled meetings as activity to avoid Pipedrive's false positives. (L)

## 9. Lessons / insights
- **P1 Report per variant with a sample-size floor and a gap-size rule** (lemlist, C25–C26).
- **Pick:** Every lesson shows n, period, metric definition and a "directional / likely / clear" badge. Nothing is auto-applied below the floor, and lessons can be undone. (L)
- Counter-evidence: reporting is a top complaint for Attio (C33), and Instantly users report analytics that don't update (C34, weak). Keep the screen to a weekly digest, not a dashboard. (L)

## 10. Onboarding
- **P1 Connect email/calendar → auto-build records → choose sharing level** (Attio, C27–C28).
- **P2 Empty states that report status, teach in place, and give a direct action incl. sample data** (NN/g, C29).
- **Pick:** Start in a sample workspace (demo company). First real value comes from connecting email to seed accounts. Connect other integrations only when a screen needs them. (L)

## 11. Settings, roles, agencies
- **P1 Separate view/edit/delete/send, each scoped all / team / own** (HubSpot, C30).
- **P2 Per-client portal with isolated campaigns and agency name** (Smartlead, C32).
- **P3 AI recommendations visible only to chosen roles** (Ramp, C15).
- **Pick:** P1 + P2 + P3. Approval routing is set per action type. Viewers and clients see outcomes, not raw AI recommendations. (L)
