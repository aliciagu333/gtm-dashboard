# Round 0 expert review: consolidated findings and fixes
> Purpose: P4a round 0 (D76). Four independent reviewers covered archetypes A–H with task walkthroughs (T1–T5), Nielsen heuristics and a WCAG 2.2 AA pass on style-preview-v11 · Load: warm · Updated: 2026-12-01 · Decision: D99 · Raw reports: research/round0/R0-AB.md, R0-CD.md, R0-EF.md, R0-GH.md

## Verdict
- **Strong:** the v11 approval card (hypothesis, Why them / Why now / Why you with sources, the criteria drawer) reads in under 10 seconds for a seed founder working alone.
- **Not ready:** before this round, 11 critical issues blocked tasks.
  - Four surfaces were undesigned: replies, the weekly lessons, the setup and step-0 screens, and role variants.
  - Today had lost parts that DESIGN_V2 requires.
  - Older docs contradicted the current model.

All findings are resolved in the design docs below. Predicted task success after the fixes is listed at the end. Real founders still have to confirm it (P7, D77).

## Predicted task success before fixes (unaided / hint / fail)
| Task | A | B | C | D | E | F | G | H |
|---|---|---|---|---|---|---|---|---|
| T1 Set up | H | H | F | F | H | F | H | n/a |
| T2 Best accounts + why | H | U | U | H | H | H | U | F |
| T3 Today's queue | H/F | H | F | H | H | F | F | n/a |
| T4 Meeting prep | H | U | U | H | H | H | U | F/U |
| T5 What worked + change | F | F | H | F | H | F | H | H |

## Consolidated issues and resolutions
Severity: C = critical (blocks a task), M = major (slows or misleads), m = minor. Where each fix lives: SPEC = docs/design/SCREENS_SPEC.md, V2 = DESIGN_V2.md, TOK = tokens.css + STYLE_TOKENS.md, COPY = UI_COPY.md, FEAT = FEATURES.md, PERM = PERMISSIONS.md.

| # | Sev | Issue (merged IDs) | Resolution | Where |
|---|---|---|---|---|
| 1 | C | Today has no LinkedIn-to-send card, agent asks, status strip, setup blockers or "since you left" (AB-01, AB-17, CD-11, EF-10) | Today order fixed: blockers → Needs you strip with 4 cells (Replies, LinkedIn to send, Meetings next 24 h, Approve) → Agent asks → Review deck → Deals that need attention (stalled only) → Last week. v11 is the visual reference for components only | V2 §3, SPEC §1 |
| 2 | C | Reply review screen undefined (AB-02) | Reply card on the approval pattern: Decision, their message, intent, drafted answer, Approve reply / Edit / Don't reply; never bulk; one per reply | SPEC §3 |
| 3 | C | Weekly lessons (T5) have no design (AB-03, CD-17, GH-09) | "Last week" card on Today (Friday to Monday) and a Lessons tab in Accounts with the same content as the weekly email; Keep/Undo for the Owner, "Suggest to {Owner}" for Members; weekly email to every role | SPEC §6 |
| 4 | C | No role layer: Admin and Member see Approve; no propose, waiting or returned states; no Viewer home (EF-01, EF-03, CD-03, GH-01, GH-02, GH-03) | Role-aware actions: Owner = Approve; Admin/Member = "Send to {Owner}"; Approve shown greyed with "Only {Owner} approves sends"; "Waiting for {Owner} (n, oldest 2 days)" group; "Returned: note" at the top; Owner cards tagged "Prepared by {name}"; Viewer home = View-only Today | SPEC §7, PERM |
| 5 | C | Whoever signs up becomes Owner; operator can't connect the founder's mailbox (CD-01, CD-02) | Setup question 1: "Who approves sends? Me / Someone else". Someone else creates a pending Owner seat (D81 pattern) and a one-click connect link for the mailbox; nothing sends until accepted | SPEC §2, FEAT F-S1-02 → Must |
| 6 | C | No workspace switcher or role badge for agencies (EF-02, GH-04) | Switcher at the top of the rail: client name, role badge in words ("Admin"), and "Written in Dana's voice" on cards; client name in the page title | SPEC §7 |
| 7 | C | Blocked states undesigned (Owner pending, sign-off, mailbox) (EF-04) | Blockers checklist above Needs you: "Nothing can send yet", with each step and its action | SPEC §1 |
| 8 | C | Non-technical setup needs Google Cloud; opt-outs by reply aren't automatic on the manual path (CD-04, CD-05) | D starts on "copy and send yourself"; a connected inbox only via the hosted verified app (Workspace); testing mode hidden. Manual path: hosted unsubscribe link suppresses instantly; the daily "Any replies? Did anyone ask you to stop?" check comes first and blocks new sends until answered; said plainly at setup | SPEC §2 |
| 9 | C | Ghost buttons have no visible focus (GH-13) | Solid 2px blue outline on every focusable element | TOK |
| 10 | M | Sequence drawer shows only subjects; founder approves bodies unread (AB-04, CD-09) | Each step expands to the full body and the To line; Edit opens it in place; Approve stays one click | SPEC §4 |
| 11 | M | No confirmation, Undo, Skip reason, Regenerate or end state; "Up next" skips without deciding (AB-05, CD-10, EF-09, GH-16, GH-18) | Status line + toast "Approved. First email Thu 9:10 their time to Jane. Undo"; Skip opens one-tap reasons; Regenerate; the peek becomes "Later"; end state "All 5 reviewed" | SPEC §4 |
| 12 | M | Sample data contradictory; tip names a prospect (AB-06, AB-07, CD-12, CD-15, EF-11) | Separate companies across deck and pipeline; the tip names the person who actually replied, and is role-aware | SPEC §8 |
| 13 | M | Pre-seed: required criteria ignored by the 7+ bar; "Why you" proof row; metric; hypothesis Keep/Kill; design-partner home; disconfirming evidence (AB-08 to AB-12, CD-24) | Required criteria are gates ("Required 3 of 3"); bulk only when all are met. Pre-seed row "What you'd build together" (no proof). Goal "Commitments this month". Hypothesis line on the card plus Keep/Reframe/Kill on the hypothesis tab. "Design partners" filter in Meetings, with the outcome card recording the rung. "What argues against" row for pre-seed | SPEC §5 |
| 14 | M | Seed: proof permission invisible; one person shown where 2 contacts are planned (AB-13, AB-14) | Chip shows permission ("Case study · anonymized"); person row per contact with a stagger note; proof library in Settings → Rules | SPEC §4–5 |
| 15 | M | Series A+: one contact vs 3–5; bulk start date overstated; tiers, buying group, kit, MAP, exit criteria not on screen; compliance unknown can bulk; stalls without reasons (EF-05 to EF-08, EF-13) | "4 people · 2 functions" stacked avatars that expand; bulk summary shows the first and last start dates; tier chip; Buying group section (non-LinkedIn sources); Series A+ kit order; regulated workspaces hold back compliance-unknown accounts; named stall reasons with thresholds from the sales cycle | SPEC §4–5 |
| 16 | M | Bulk approve could release work edited by others; invites approving before review (GH-05, CD-23) | Held back: new segment, edited by someone else, required criterion missing, compliance unknown (regulated). The summary lists the company names | SPEC §4 |
| 17 | M | Setup gaps: no time budget, step-0 screens, forwarding steps, DNS steps; stage words don't fit bootstrapped founders (AB-15, CD-06, CD-07, CD-08, GH-11) | Setup screens specified, including minutes per day, step 0 per stage, forwarding walkthrough with "Check now", plain DNS status with "Send these steps to whoever set up your website", stage asked by traction ("No customers yet / 1–30 / repeatable") and mapped; 3-step join for invited users | SPEC §2 |
| 18 | M | Accounts list: no "Meets N", no sort, no owner filter (AB-16, GH-10) | Each row shows "Meets N of 10" and sorts by it; Mine/All toggle (default Mine for Members) | SPEC §5 |
| 19 | M | Viewer redaction hides the why; co-founder can't read kits (GH-07, GH-08) | Viewers see the hypothesis and Why rows; only drafts and reply bodies are hidden; Owner toggle "Can read meeting kits" | PERM |
| 20 | M | Agency: cross-client view is Should (EF-12) | Counts-only cross-client list (no content crosses workspaces) and per-client weekly emails become Must for beta | FEAT F-S8-10, F-S8-16 |
| 21 | M | Contrast: --ink-3 text 3.06–3.36; focus ring 1.83:1 (GH-14, GH-15) | Tertiary text #68696e (≥5:1 on every surface); no opacity on text; solid focus outline | TOK |
| 22 | M | Mobile: navigation disappears; overflow at 320 px (AB-23, CD-16, GH-17, GH-21) | Bottom tab bar under 860 px; wrapping rules at ≤480 px; tables stack into labelled rows | TOK, SPEC §8 |
| 23 | M | Jargon for D (CD-18) | Plain-language mode on by default when the founder picks "No customers yet" or services: follow-up emails, daily limit, recent news, customer type | COPY |
| 24 | M | Warm-path criterion needs LinkedIn data (CD-14) | Only from founder-given data (contacts, email history, investor list); otherwise Unknown | SPEC §5 |
| 25 | m | "8/10" reads as a score; mixed wording (AB-18, EF-15, CD-13, GH-26) | "Meets 8 of 10" everywhere; ⓘ "Set from your setup answers. Edit in Rules." | COPY |
| 26 | m | Criteria drawer lacks a "not met" state (AB-19) | Met ✓ (source) / Not met ✕ (source) / Unknown ? | SPEC §4 |
| 27 | m | Two blue buttons; Replies count mismatch; Approve status says "Waiting"; rail counts category (AB-20, AB-22, CD-19 to CD-21) | One blue button per screen region; one number per cell; "Needs you" amber; rail shows a dot, not a count | SPEC §1 |
| 28 | m | Stage chip not clickable; "Meetings today" (AB-21, EF-14, EF-17, CD-22) | Header chip "Seed · change"; "Next 24 hours" | SPEC §1 |
| 29 | m | A11y details: aria-live, ⓘ toggle, bulk focus, aria-hidden decorations, 24 px targets, reduced motion, real source links, h1, keyboard keys (AB-24, EF-18, GH-19 to GH-25, GH-27) | All adopted as build rules | SPEC §8, TOK |
| 30 | m | Role-unaware copy (GH-12, EF-16) | ⓘ and notes name the approver ("Sam approves each account once; each reply separately; any reply stops the sequence") | COPY |

## Doc contradictions resolved
- **Current source of truth:** DESIGN_V2 + SCREENS_SPEC + D84–D99.
- **Banners added:** IA.md, FLOWS.md, DESIGN_RULES (rules 33, 37, 45) and the TEST_PLAN prototype reference now carry a "superseded where it conflicts" banner, with a pointer to the governing rule. The specific conflicts are:
  - item-by-item approval and the 60-second hold
  - a 7-page navigation with Replies, Pipeline and Lessons pages
  - two stage modes
  - "the person who signs up is the Owner"
  - client Guest approval
  - in-app Lessons screen
- **PERMISSIONS** rows updated: per-account approval, a bulk-approve row, Viewer reasoning visible, kit toggle, report-only reply categories.
- **TEST_PLAN** updated:
  - tasks name the 3 screens and the weekly email
  - roles switch through real role accounts, not a "Viewing as" switch
  - the gate is UX-Lite ≥80 with a SUS ≥68 floor, matching DESIGN_V2 §7
- **UI_COPY** pattern section updated to v11 wording ("Approve", "Show sequence", "Meets N of 10"). "Stalled" added to the status words. Rule numbering fixed.
- **STYLE_TOKENS and D88** now note the D94 fonts and the corrected tertiary color. The UI_COPY v7 serif proposal is marked rejected (D94).
- **Opt-outs** stop queued steps immediately; 48 h is only the confirmation (P4/P13 wording).

## Predicted task success after fixes (to be confirmed by real users in P7)
All tasks are predicted unaided or hint for every archetype. None is predicted to fail. Most likely to still need a hint:
- **D at T1:** DNS and forwarding outside the app.
- **E at T4:** depth of the security packet.
- **A at T1:** writing a usable hypothesis.

## Needs real users
- Whether founders read evidence before approving, and whether bulk turns into rubber-stamping.
- Owner approval speed for C, F and G, and how they feel about greyed controls.
- "Meets N of 10" read as a score?
- Whether the daily load fits 10–20 minutes.
- Setup drop-off for D.
- How the tip is received.
- Comfort with LinkedIn paste.
- Use of the weekly email.
- Screen-reader experience of the deck.
