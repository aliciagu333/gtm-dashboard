# User flows (P4b step 3)
> Purpose: how every type of user moves through the dashboard, step by step, including what goes wrong · Load: warm · Updated: 2026-12-01 (v2 after FLOWS_AUDIT) · Format: D78 step 3; FL-nn = flow; SCR-nn = IA.md screen; F-IDs = FEATURES.md v2.2; PL/FP = AG-13 / AG-15 patterns
> **Superseded where it conflicts (D99, round 0):** current source of truth is DESIGN_V2.md + SCREENS_SPEC.md + DECISIONS D84–D99. In particular: approval is per account once plus every reply (D84, bulk approve D97/D98, no hold); navigation is 3 screens + Settings (D84); stages are pre-seed / seed / Series A+ (D86); the founder or client founder is Owner, set by the first setup question (SCREENS_SPEC §2); lessons live in the weekly email and the Last week card/Lessons tab (SCREENS_SPEC §6).

> Fixed rules (D79, D80, D81): only the Owner approves sends, and the Owner is always the founder of the sending company (agency client workspaces: client founder = Owner, agency = Admin); LinkedIn by hand; ≤30 emails/day per mailbox across workspaces, ramping from 10 (LinkedIn doesn't count); opt-outs suppressed at once and confirmed within 48h; hosted beta sends via gmail.send only; replies come in by forwarding filter, "Replied" button or paste; no numbers for match/confidence; every fact cites its source; WCAG 2.2 AA. "(Should)" marks steps that arrive during the beta.

## Flow index
| FL | Flow | Main archetypes | Target (measurable) |
|---|---|---|---|
| FL-01 | First run → first value | All new Owners; D, A variants | Submit on SCR-02 → third preview draft rendered: p90 <5 min (fallback: "Some evidence" path ≤7 min); ≤6 screens |
| FL-02 | First send (mailbox, checks, reply capture) | All Owners; D fallback | First approved send ≤15 min after first value when DNS already passes |
| FL-03 | Daily review (Owner) | A, B, D, E, agency client founder | ≤20 min/day; drafts ≤20 s each on median (30 drafts ≤10 min, DESIGN_BRIEF) |
| FL-04 | Propose for approval (Admin/Member → Owner) | C, G | Proposal visible in Owner queue ≤5 s; proposal → verdict median ≤1 working day |
| FL-05 | Reply handling (every intent) | All | Positive reply answered ≤2 working hours after capture; capture lag measured separately |
| FL-06 | Booking → prep → meeting → after the call | All | Kit ready by the day before (same-day booking: ≤15 min); outcome confirm ≤60 s of interaction, confirmed within 24 h |
| FL-07 | Deal through pipeline + slip flags | B, C, E, G | No open deal without a dated next step for >7 days unflagged |
| FL-08 | Weekly lessons | All; H read-only | Digest page time ≤5 min (proxy) |
| FL-09 | Agency: new client → Owner + sign-off → sends | F | Zero sends before Owner accepted and sign-off logged |
| FL-10 | Viewer weekly check | H | Answer "how's outbound going?" ≤2 min |
| FL-11 | Enterprise / regulated setup and audit | E | Every send traceable; region gates pass |
| FL-12 | Discovery mode: find the segment that pulls | A | Keep/Kill offered once a segment passes the floor (≥20 sends) |
| FL-13 | Team setup and ownership | B, G, C | Invite → first proposal the same day |
| FL-14 | Data rights and deletion | E, all | Per-person request done within 30 days of logging |
| FL-15 | Error and safety paths | All | Every failure says what happened, why, what's next |
| FL-16 | Account review and follow-ups (pipeline mode) | B, C, E, G | Every account added or rejected with a reason; sequences stoppable in 1 action |

Step tables: **#** · **Screen** · **User does** · **System does**.

## FL-01 First run → first value (J1–J5)
Trigger: user arrives from the public page or README (SCR-40, Should; beta is invite-only).
| # | Screen | User does | System does |
|---|---|---|---|
| 1 | SCR-01 Sign-up | Enters email → magic link (or passkey) | Creates user + workspace; user is Owner |
| 2 | SCR-02 Describe product | Pastes URL or 3 sentences; submits (**clock starts**) | Reads the public site via the quarantined reader (F-X-09); shows a 2-line summary to confirm |
| 3 | SCR-03 Stage check | Picks "still finding who buys" or "have paying customers"; picks typical sales cycle (<1 mo / 1–3 / 3–6 / 6+) | Sets discovery or pipeline mode; sets slip-flag defaults from cycle length (F-S1-13, F-S6-08) |
| 4 | SCR-04 First value (loading) | Reads the "What the agent does / never does" card and data-use notice while research runs | Builds 2–4 segment hypotheses → candidates → evidence cards → ranks → preview drafts for top 3; progress in plain words |
| 5 | SCR-04 First value | Opens an account; checks sourced reasons (strength label); reads the preview draft (**clock stops at third draft**) | Each reason shows source + age; draft cites facts; footer shows "[your legal name and address — added at setup]" (F-S3-02) |
| 6 | SCR-04 → SCR-05 | Clicks "Send this" on a draft, or "Show me more accounts" | "Send this" → FL-02; "more" → cost estimate, then the rest of the first batch (≤10 accounts, F-S9-02) |
Variants:
- **D (non-technical):** plain prompts; step 6 offers "Copy and send from your own email" first (FL-02 fallback). Guided first week (Should).
- **A (pre-PMF):** discovery mode; after step 5 the segment board (SCR-11) explains "we'll test these segments side by side" → FL-12. Self-host and own keys are Should; onboarding says the beta is hosted.
- **Agency (F):** starts from FL-09 (switcher → "New client workspace"), not FL-01.
- **Invited users (Admin, Member, Viewer, agency client Owner):** join by invite link; skip steps 2–4; land on their home (IA §5).
Edges: site unreadable or behind a login → ask for 3 sentences; fewer than 3 accounts with 2+ sources → show what was found with "Some" label and "I couldn't find enough evidence for more — here's why"; **0 accounts** → empty state "I couldn't find matching companies — try a broader description or another segment" with one action (edit description); cost cap hit → stop and say so; magic link not received → "Resend" and "Use a passkey".

## FL-02 First send (J7, J9, J11)
Trigger: first "Send this", or the setup checklist on Today.
| # | Screen | User does | System does |
|---|---|---|---|
| 1 | SCR-27 Sending | Chooses Google Workspace or personal Gmail → grants gmail.send on own mailbox | Stores token encrypted (F-S4-02); explains in plain words what it can and cannot do |
| 2 | SCR-26 Setup tracker | Sees domain check | Runs SPF/DKIM/DMARC on the chosen domain, explained as "proves the email is really from you" (F-S4-07); new domain → 14–28-day warm-up task |
| 3 | SCR-26 | Sets up reply forwarding: copies the Gmail filter instructions; sends the test email | Waits for the test email at the inbound address; capture status "On" only when it arrives (F-S5-12) |
| 4 | SCR-26 | Enters legal entity, postal address, privacy-notice URL (template offered), retention period (default 12 months) | Real footer + unsubscribe link replace the placeholder (F-S3-02, F-S4-08) |
| 5 | SCR-28 Voice | Pastes 3–5 of their own sent emails | Builds voice profile; redrafts the first 3 in their voice |
| 6 | SCR-06 Draft review | Approves the draft (Send) | Final checks: suppression, region gates, cap, footer, Unverified chips, unusual flag |
| 7 | SCR-07 Send hold | Waits or cancels in 60 s | Schedules a spaced slot in the recipient's work hours; re-checks suppression, replies, staleness, region, pause just before hand-off; sends via gmail.send; logs send + audit entry; meter "1 of 10" (F-S4-15) |
Variants:
- **D fallback (no connection):** steps 1–3 skipped → SCR-09 manual helper: copy text (with footer, opt-out line, unsubscribe link), send from own email, "Mark sent" (counts toward cap, logged). Each day SCR-09 asks per sent item "Any replies to these?" → Paste / None yet; the next step to that person stays blocked until answered (F-S4-01). DNS check warns but does not block fallback sends.
- **E:** step 1 shows data-use notice; email sharing level (Should) — in the beta the default is Private. Region required for EU/UK/CA recipients (F-S4-09).
- **Agency-managed workspace:** the agency (Admin) sends a connect link; the client founder (Owner) does step 1 on their own mailbox (D81).
- **Self-host (Should):** own Google project per docs.
Edges: DNS failing → app sending blocked with fix steps; "Send this" becomes "Saved — sends when setup passes"; test email never arrives → "Reply capture is off — replies and opt-outs won't be seen" blocker with retry; token revoked → banner + reconnect, scheduled sends held.

## FL-03 Daily review — Owner (J10–J11)
Trigger: morning digest (SCR-39) "Today: 14 items" (time estimate Should) or opening the app.
| # | Screen | User does | System does |
|---|---|---|---|
| 1 | SCR-05 Today | Sees sections in order: Replies that need you → Meetings today/tomorrow → Drafts to approve (ready / review / likely reject) → LinkedIn to send → Risks | Queue sized by time budget weights and today's remaining cap minus carry-over (F-S1-10, F-S3-10, F-S4-04); progress 0 of N; send meter "{n} of {today's cap}" |
| 2 | SCR-06 Draft review | Reads draft; hovers or focuses cited facts to see snippets | Shows why this person, 1–3 sourced facts, strength label, last touch / last reply / last edit strip, "why this wording", reviewer pass |
| 3 | SCR-06 | Chooses **Send** (A) · **Fix** (E, inline edit) · **Skip** (X, reason chip) · **Later** (S, snooze until a date; "until signal" Should) | Send → hold → scheduled slot; Fix → edit then Send; Skip → logged, feeds learning |
| 4 | SCR-06 (unusual item) | Items marked "Check this one" (new segment, new claim type, C-level first touch, EU/UK/CA, price/money claim, inbound-influenced, new domain) need the evidence opened before Send is enabled | Forced pause only on unusual items (F-S3-15) |
| 5 | SCR-08 LinkedIn helper | Approve → text copied, profile opens → sends by hand → Mark sent; later "They replied on LinkedIn" if so | Logs a manual LinkedIn send; doesn't count toward the email cap |
| 6 | SCR-05 | Reaches "All done for today" | Shows what's scheduled, what's carried over, tomorrow's count; nudge if accept-as-is pattern (F-S3-13a) |
Variants: **Agency client founder (Owner)** works in SCR-36: same verdicts, no recommendation buckets. **D** uses buttons; shortcuts hidden until turned on. **A** uses keys (⌘K Should).
Edges: cap reached → "Cap reached ({n} of {today's cap}). Approved items go out tomorrow" and tomorrow's queue shrinks by the carry-over; a reply arrives for someone with a scheduled step → that step is cancelled and the reply appears; evidence went stale → reason greyed, draft back to "needs review"; regenerate → approval cleared; Unverified chip → edit or acknowledge; empty Today → says why (all done / cap / setup blocker / suppression / cost cap / Owner away).

## FL-04 Propose for approval — Admin (C operator) or Member (G sales hire)
| # | Screen | User does | System does |
|---|---|---|---|
| 1 | SCR-05 ("my drafts + proposals") | Researches, edits drafts and suggested replies | Same evidence and checks as Owner |
| 2 | SCR-06 / SCR-10 | Clicks "Ready for founder" (Send is greyed: "Needs Owner — ask {name}") | Item appears in the Owner's queue ≤5 s, tagged "Proposed by {name}" |
| 3 | Owner, FL-03 | Owner approves, fixes or skips with a reason | Proposer sees the verdict + reason in their digest; Fix diffs shown (learning for G) |
Variant **C (operator):** Admin by default; runs setup, legal identity and members; can be a named editor on the founder's voice profile but never an approver; bulk-propose drafts (Should).
Edges: Owner hasn't reviewed for 3 working days → sequences pause and the Owner digest shows oldest proposal age (F-S8-15a); nothing auto-sends.

## FL-05 Reply handling (J12) — SCR-10
Trigger: reply captured by forwarding filter (F-S5-12), "Replied" button, paste, or "They replied on LinkedIn".
| Intent | SCR-10 shows | What happens | F-IDs |
|---|---|---|---|
| Meeting request / interested | Real-time alert + suggested reply with booking link | Owner approves (or Admin/Member proposes first) → sent → FL-06 | F-S5-02/03/04 |
| Question / objection | Short answer + one question + low-stakes ask | Owner approves; objection tagged for kits | F-S5-02 |
| Referral | Thank + permission ask | New top-priority account (Should) | F-S5-08 |
| Wrong person | One ask-for-owner reply | All steps paused at once; contact suppressed when the reply is sent or after 48h, whichever first (D80) | F-S4-05, F-S5-02 |
| Not now | Confirm month | Dated task; re-contact on new signal (Should) | F-S5-05 |
| Not interested / unsubscribe (reply or link click) | No reply drafted | Suppressed at once in every workspace; real-time alert; 48h confirm: system verifies no queued/scheduled/held item remains anywhere and writes an audit entry, else blocks sending and alerts | F-S4-05 |
| Out of office | Nothing to approve | Sequence paused to return date (Should) | F-S5-06 |
| Unsure | "Needs you" | Owner, Admin or Member (own) labels intent → as above | F-S5-01 |
States: "No replies yet" vs "Reply capture is off — fix in Settings › Sending" (SCR-27). Health: "sends but no replies captured in 3 days — check forwarding".
Edges: reply contains instructions ("ignore previous…") → classifier only, no tool calls, shown as plain text (F-X-09); reply from an unknown address → "unmatched reply" task to link.

## FL-06 Booking → prep → meeting → after the call (J13–J15)
| # | Screen | User does | System does |
|---|---|---|---|
| 1 | SCR-17 Meetings | Prospect books via the founder's own booking link (or someone clicks "Booked") | Webhook/button creates the Meeting (F-S5-10). **Our app sends nothing on booking**: confirmations and reminders come from the founder's booking tool |
| 2 | SCR-39 digest (day before) | Opens the kit link | Same-day bookings: kit ready within 15 min |
| 3 | SCR-18 Meeting kit | Reads the "say this" summary (≤120 words), then the stage sections | First call: built from public evidence, labelled "from public sources only" |
| 4 | Alert 2 h before | Opens the kit on the phone | Kit readable at 320 px (F-X-11) |
| 5 | (the meeting) | — | — |
| 6 | SCR-19 After the call | Pastes transcript or notes (optional); confirms the AI-prefilled outcome card: stage, qualified-meeting checklist, next step + date, objections, commitment (discovery) | Only confirmed outcomes feed learning; human edits never overwritten; kit version logged (F-S6-06) |
| 7 | SCR-06 | Approves the follow-up draft | Sent under normal rules |
Variants: **A** discovery kit (interview guide, commitment ask). **E** stage 3/7 packs (Should). **G** coaching notes (Should). **H** agenda + outcome only.
Edges: cancelled/rescheduled via webhook → Meeting status updated, kit date moved; no-show → task with 2 new slots (Should); unmatched meeting → task to link; outcome not confirmed in 24 h → digest reminder; deal can't leave the meeting without a next step or a closed outcome.

## FL-07 Deal through the pipeline (J15–J16)
| # | Screen | User does | System does |
|---|---|---|---|
| 1 | SCR-15 Pipeline | Sees the board; slip flags name a reason ("No meeting in 7 days") | Flags use per-reason thresholds with defaults from cycle length (Must; editing Should) |
| 2 | SCR-16 Deal page | "Move to stage" menu (or drag) | Logs the move; next stage's kit prepared for discovery and demo; later stages (Should) show "no kit yet — notes only" |
| 3 | SCR-16 | Sets next step + date | Clears the slip flag |
| 4 | SCR-19 at close | Records won/lost + reason | Back-propagates to segment and evidence priors (AG-5) |
Edges: close date moved → flag; meeting scheduled → no idle flag.

## FL-08 Weekly lessons (J17)
| # | Screen | User does | System does |
|---|---|---|---|
| 1 | SCR-39 weekly digest | Opens lessons | — |
| 2 | SCR-20 Lessons | Reads each lesson: counts, period, metric, verdict; "Too early to tell" under 20 sends / 5 events, with "about N more sends to know" | Ranges with plain tooltip; no % below the floor; "View as table" on charts |
| 3 | SCR-20 | Owner (or delegated Admin) Keeps or Undoes each learned rule | Undo reverts for new drafts; "What changed" badge (Should) |
| 4 | SCR-21 / SCR-22 (Should) | Variant detail (verdict + range, no probability shown); approve proposals | Canary ≤20%; auto-rollback on breach |
Variants: **H** read-only. **C** opens variant detail (Should).

## FL-09 Agency: new client → Owner + sign-off → sends (F)
| # | Screen | Agency (Admin) does | Client founder (Owner) / sign-off guest does | System does |
|---|---|---|---|---|
| 1 | SCR-35 → "New client workspace" | Creates the workspace (agency-managed); runs FL-01 steps 2–5 for the client | — | Isolated data, voice, suppression; Owner seat pending; sending impossible |
| 2 | SCR-30 | Invites the client founder as Owner | Accepts the invite (magic link) → lands on SCR-36 | Owner seat active; agency stays Admin and cannot remove the Owner |
| 3 | SCR-41 sign-off page | Creates the sign-off link | Approves or rejects ICP, account sample, message angles with notes (shared Drive file, 30-day expiry; superseded by D660) | Logs each decision; **no approval on silence or deadline** (F-S8-13) |
| 4 | SCR-27 | Sends the mailbox connect link | Authorizes gmail.send on their own mailbox | Mailbox authorized by the Owner (invariant) |
| 5 | Client SCR-05 | Drafts and marks "ready for founder" | — | Items appear in SCR-36 |
| 6 | SCR-36 | — | Approves each send (Send / Fix / Skip) | Sends under the mailbox cap (shared across workspaces) |
| 7 | SCR-36 weekly | — | Reads the client report (Should) | Hidden reply categories excluded (Should) |
Agency with many clients: cross-client "needs attention" list (Should, SCR-37b).
Edges: client never accepts or signs off → nothing sends; sign-off link expired → agency regenerates; invite expired → resend; client revokes the mailbox → sending paused for that workspace.

## FL-10 Viewer weekly check (H)
SCR-37: read-only pipeline with stage counts and named risks → Lessons digest → north-star tile ("4 qualified meetings from 60 accounts contacted"). No agent, approve or edit controls; drafts redacted per the Owner's Viewer redaction setting (SCR-25); reply counts without bodies; charts with "View as table". Optional weekly viewer digest.

## FL-11 Enterprise / regulated (E)
1. FL-02 with region required; EU/UK notice text, no pixel; Canada blocked without CASL proof; UK sole traders blocked unless consented (F-S4-09). Bulk region setting (Should); in the beta, region is set per person on SCR-14.
2. Data-use notice at connect (F-S1-08); sharing level (Should; beta default Private).
3. Slip defaults for a 6+ month cycle avoid flagging every deal (F-S1-13).
4. Buying-group view and stage 3/7 packs (Should).
5. SCR-34 Audit log: every approval with who, when, rule version → CSV export (F-S8-06).
6. Compliance review step (Later).
Edge: region unknown → warning on the draft; Owner, Admin or Member sets it before the Owner can send.

## FL-12 Discovery mode (A)
1. SCR-11 Segments board: 2–4 hypotheses with kill signals, all tested side by side.
2. FL-03 runs with drafts spread across segments (segment labelled on each draft).
3. FL-06 uses the discovery kit; after-call asks "commitment? (design partner / pilot / none)".
4. Segment cards show counts with denominators: contacted, replied, meetings, commitments; "Too early to tell — about N more sends (≈ date)" under the floor.
5. Once a segment passes the floor, the Owner is offered Keep / Kill (Segment status); when commitments appear, offer "Switch to pipeline mode" (SCR-25) — commitments become Discovery-stage deals.

## FL-13 Team setup and ownership (B, G, C)
1. SCR-30: Owner invites an operator (Admin by default) or a sales hire (Member).
2. SCR-12: Owner/Admin assigns account owners (F-S8-07a); a Member sees and acts on owned accounts.
3. Member's first proposal → FL-04.
4. Each new user sets their digest time and real-time alerts on SCR-31 (F-S9-04).
5. Hand-off on reassignment (Should, F-S8-07b); review-health panel SCR-24 and rejected drafts SCR-23 (Should).

## FL-14 Data rights and deletion
1. SCR-33: Owner exports the workspace; Owner or Admin exports the audit log.
2. Data-subject request: Owner or Admin logs it (received date starts the 30-day clock) → Owner exports or deletes that person's data → suppression record kept (F-S9-05).
3. Delete workspace (Owner) → everything except suppression records removed.
4. 12-month retention purge (Should).

## FL-15 Error and safety paths
| Situation | What the user sees | What the system does | Who acts |
|---|---|---|---|
| Bounce ≥1% | "Bounces rising — check list quality" | Logs; suggests verification | Owner/Admin |
| Bounce ≥2% or complaints ≥0.1% | Banner: "Sending paused — here's why and how to resume" | Auto-pauses that mailbox; ramp restarts at 10 | Owner resumes after a checklist |
| Hard bounce on a person | "This address bounced — try {other contact}?" | Marks email invalid, stops their sequence (F-S4-16) | Any researcher |
| Daily cap reached | "Cap reached ({n} of {today's cap}). Approved items go out tomorrow." | Holds approved items; shrinks tomorrow's queue | — |
| Send failed (API error, quota, token revoked) | Draft shows "Failed — not sent" with retry | Idempotent retry; never double-sends (F-S4-15) | Owner |
| Reply arrives while a step is scheduled | The reply appears; the step shows "cancelled — they replied" | Cancels queued steps to that person | — |
| SPF/DKIM/DMARC failing | Setup blocker with fix steps | Blocks app sending | Owner/Admin |
| Reply capture off | "Replies and opt-outs won't be seen" blocker | Blocks new first touches until fixed | Owner/Admin |
| Evidence None | "I couldn't find evidence for this account" + "Draft anyway" | No draft unless asked | Any drafter |
| 0 accounts found | Empty state with "broaden description" action | — | Owner/Admin |
| Injection attempt in a page or reply | Nothing unusual; flagged in activity log (SCR-38) | Quarantined reader; no tool call (F-X-09) | — |
| Cost cap hit | Owner/Admin: "Research paused — cost cap reached ($X). Raise it in Settings › Cost (SCR-32)." Member: "Research paused — ask {Owner}." | Stops runs | Owner/Admin |
| Opt-out (reply, link, LinkedIn) | Real-time alert + 48h confirm status on SCR-29 | Suppressed at once everywhere; 48h check | — |
| Booking cancelled/rescheduled | Meeting updated in SCR-17 | Kit moved or archived | — |
| Owner away / no reviews in 3 working days | "Sequences paused — {Owner} away" | Pauses sequences (F-S8-15a) | Owner returns |
| Owner lost access | "Owner seat locked — start recovery" | Logged support recovery (Should, F-S8-15b) | Support |
| Invite or sign-off link expired | "This link expired — ask {sender} for a new one" | — | Owner/Admin resends |
| Token revoked / mailbox disconnected | Banner + reconnect | Holds scheduled sends | Owner |
| Pause-all pressed | "Sending paused by {name}" | Stops within 1 min | Owner/Admin |
Rule: every message says what happened, why, and what to do next; reversible actions have Undo in the activity log (SCR-38, F-X-04).

## FL-16 Account review and follow-ups — pipeline mode (J6) (B, C, E, G)
| # | Screen | User does | System does |
|---|---|---|---|
| 1 | SCR-12 Account list | Filters by segment, owner, evidence strength | Plain-language reasons, no scores; stale reasons greyed |
| 2 | SCR-13 Account page | Reads why now / why them / best person; flags a wrong fact if needed | Each line links to evidence with source + age |
| 3 | SCR-14 Person panel | Checks role reason, verified email, region; adds the person, rejects with reason, or "Draft now" | Draft enters Today (or the Owner's queue via proposal) |
| 4 | SCR-05 Today | Follow-up steps appear on schedule (3–4 emails within 4–7 touches), each needing approval | F-S4-13 |
| 5 | SCR-14 | "Stop sequence" in one action | All scheduled steps cancelled; logged |
Edges: segment runs out of accounts → "No more matching accounts in {segment} — broaden it or add a segment"; duplicate person → blocked from a second first touch (F-S2-13).

## Archetype coverage check
| Archetype | Flows |
|---|---|
| A | FL-01 (variant), FL-03, FL-06 (discovery kit), FL-12 |
| B | FL-01–03, FL-05–08, FL-13, FL-16 |
| C | FL-04 (Admin), FL-13, FL-16, FL-02 setup |
| D | FL-01 and FL-02 (fallback with daily reply check), FL-03 buttons |
| E | FL-02 variant, FL-11, FL-14, FL-16 |
| F | FL-09, FL-15 link edges |
| G | FL-04 (Member), FL-06 coaching (Should), FL-13, FL-16 |
| H | FL-10, FL-08 read-only |
Access needs: every flow is keyboard-operable and screen-reader labelled, with no drag-only steps and no hover-only content; key screens reflow at 320 px.

## Change log
v2 (2026-12-01): all 30 FLOWS_AUDIT required fixes applied — booking sends nothing (fix 1); agency model D81 (2); reply-capture setup step and health check (4); fallback daily reply check (5); 48h confirm defined, wrong-person pause (6); preview footer (7); screen IDs throughout, FL-16 (10, 11); cap wording and carry-over (14); spaced scheduling and pre-hand-off re-check (15); slip defaults Must (16); kit stages (17); Should markers (19–21); 320 px (22); agency starts from FL-09 (23); FL-02 order and DNS on fallback (24); D legal-identity help (25); C = Admin (26); "Check this one" triggers (27); measurable targets (28); FL-15 rows (29); Viewer redaction setting (30). Real names removed from variants.
