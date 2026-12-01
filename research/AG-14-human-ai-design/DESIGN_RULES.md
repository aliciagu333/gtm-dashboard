# AG-14 Design Rules — review-first AI outbound + meeting-to-close dashboard
> Serves: R1, R2, R29, R30, R33 · Run: 2026-11-30 · Revised 2026-12-01 after AUDIT.md · Claim IDs refer to AG-14 FINDINGS (AG-7 C#, AG-6 G#, AG-12 where noted). "L" = judgment.
> **Note (D99):** rules 33 (named delegate), 37 (item-by-item approval) and 45 (client Guest approves sends, per-client caps) are superseded by D81/D84/D97/D98: only the Owner approves sends, per account once plus every reply; Admins and Members "Send to {Owner}"; caps are per mailbox. See docs/design/SCREENS_SPEC.md §7.


Project rules these design rules must never break: the founder (Owner) approves every send; LinkedIn is sent by hand; hard cap 30 sends/day per mailbox, ramping from 10 (AG-6 G5); opt-outs honoured within 48h, target immediately (AG-6 G21); sending uses gmail.send only in hosted Phase A (AG-12); no numeric AI confidence.

## A. HAX-derived rules (C1, C2; mapping to this product = L)
| HAX | UI rule for this product |
|---|---|
| G1 Make clear what it can do | A first-run "What the agent does / never does" card: finds accounts, drafts, books. It never sends email without the founder's approval and never sends LinkedIn at all; the founder sends LinkedIn by hand. |
| G2 Say how well it does it | Show measured quality per capability from the user's own history: "You edited 6 of the last 10 drafts." No invented accuracy %. |
| G3 Time services on context | Show meeting prep in the digest the day before, and again 2 h before the meeting (see §F). Never interrupt mid-review. |
| G4 Show relevant info | The review card shows only the draft, why this person, 1–3 sourced facts, and a next step. Everything else goes behind "More". |
| G5 Match social norms | Drafts default to plain, human tone. Never claim to be the founder in metadata. Respect the recipient's local time and language. |
| G6 Mitigate social biases | Never use protected traits (age, gender, ethnicity inferred from names or photos) in targeting or personalisation. Show the targeting criteria used. |
| G7 Efficient invocation | Every record has "Ask agent" (re-research, redraft shorter, find another contact). A command palette (⌘K) reaches all actions. |
| G8 Efficient dismissal | One-key reject (X) with an optional reason chip. Dismissed items do not reappear unless their data changes. |
| G9 Efficient correction | Edit inline in place. Editing must cost less effort than approving as-is (AG-7 C23). Corrections to facts propagate to the account record. |
| G10 Scope when in doubt | If evidence is thin, draft a shorter, generic-safe version and label it "Low evidence — generic draft". Offer alternatives instead of one confident draft (C4). |
| G11 Say why | "Why this account / person" lists checkable facts with source links (C8), not a narrative explanation (C7). |
| G12 Remember recent interactions | The draft view shows the last touch, the last reply and what the founder edited last time for this account. |
| G13 Learn from behaviour | Edits and rejects feed learning. Show "Learned: you remove exclamation marks" with Keep / Undo. |
| G14 Adapt cautiously | Learned changes apply to new drafts only, are announced, and can be reverted per rule. No silent template changes. |
| G15 Granular feedback | Reason chips on reject or edit: wrong person, wrong fact, tone, timing. Also per-fact "wrong" flags. |
| G16 Convey consequences | Before approval show who receives it, when, which connected mailbox sends it (via gmail.send, AG-12), that it cannot be recalled once sent, the in-app hold time before hand-off (rule 11), and "today x of cap". For LinkedIn items show "You send this by hand" (rule 41). |
| G17 Global controls | Workspace-level pause-all-sending, daily caps (adjustable down only; hard ceiling 30/day, ramp from 10, AG-6 G5), tone defaults, and do-not-contact/suppression lists, visible in one Settings → Agent page. |
| G18 Notify about changes | A changelog of agent and model or learning changes appears in the digest; "What changed" badge on affected drafts. |

## B. PAIR-derived rules (C3, C4, C5)
1. Use progressive disclosure for explanations. The summary line is always visible; detail opens on demand (C4).
2. When data is missing, say so and hand the judgment back: "I couldn't find recent funding news; check before mentioning growth" (C5, C10).
3. Add explanation detail as stakes rise. Pipeline-stage objection and proof suggestions for late-stage deals show full sources; early drafts show a summary (C5).
4. Give a recovery path for every AI error: Undo, Report wrong fact, Teach the agent (C5).
5. Explain data use at onboarding: which sources are searched, what is stored, and how to delete it (C5).

## C. Trust, sources, uncertainty, errors, undo
6. **Claim-level sourcing.** Each factual sentence in a draft or brief links to a source snippet with title, date and URL, previewed on hover or focus. C8/C9 show citations raise trust even when wrong; that checkable snippets fix this is L. Never show a source count badge on its own.
7. **Unsourced fact = "Unverified" chip.** Sending needs an edit or explicit acknowledgement. Use this forcing function only on factual lines, not tone (AG-7 C24).
8. **No numeric AI confidence or "match score %"** (C6, C9, C12). Use categorical evidence strength (Strong: 2+ independent sources / Some: 1 / None), and say what the user should do at each level (C4).
9. **First-person uncertainty in agent notes:** "I couldn't confirm…" (C10).
10. **Highlight likely-edit spans** (personal facts, numbers, names, claims about the prospect), not model-uncertain tokens (C11, code study; transfer to email is L).
11. **Undo over confirm** for reversible actions (archive, reject, edit, stage change): a toast with undo (L) that is announced as a status message (WCAG 4.1.3), does not depend on a timer alone (2.2.1), and is mirrored in a persistent activity log where undo stays available. Irreversible actions (sending, booking) need explicit approval plus an in-app hold (e.g. 60 s, L) before hand-off to Gmail; once handed off, a send cannot be recalled (C15).
12. **Review-health panel:** per-user accept-as-is %, edit %, reject %, median seconds per review, oldest queued item age (C13, C15). Nudge, never block, when accept-as-is rises and edit rate falls over 2+ weeks (C13 signals; thresholds L). Falling review time is an optional extra signal (L; C13 actually found latency rose). Each user sees their own panel; Owners see team aggregates; say so on the panel (L).
13. **Cap the daily queue** at the lower of the send cap (30/day, ramping from 10) and what the user can review in their stated time budget. Throttle generation rather than letting the backlog grow (C15; sizing by time budget is L).
14. **Keep rejected drafts** in a filterable "Rejected" view to reveal agent drift (C15).
15. **Test every mitigation** (labels, warnings, forced checks) with users before rollout; mitigations can backfire (C12). "5+ users" is L; until P7 beta, test via expert review and dogfooding (D77).

## D. Metrics display (small samples)
16. **Lead with counts:** "3 of 40 replied", with the rate secondary (C18).
17. **Too early to tell:** below 20 sends or 5 events in the cell, show the counts and "Too early to tell" instead of a % or trend arrow (L thresholds).
18. **Show a plain-language range by default:** "likely 3–20%", with a tooltip saying "the true reply rate is probably in this range; more sends narrow it" (for D). Use a Wilson interval (C33, L). Showing ranges by default is L: C17 shows authors omit uncertainty, C16 favours dotplots, and C9 shows confidence displays can lower trust.
19. **Comparisons use 3 states:** ahead / no clear difference / behind, plus "about N more sends to know" (C19).
20. **Never chart a rate without its denominator** in the tooltip or a table. Do not emphasise a point estimate over its range (C16).
21. **Every KPI has context** (target, previous period or baseline). Fit the overview on one screen. Follow overview → needs attention → detail → action (C20).
22. **Use colour sparingly:** neutral greys plus one accent for "needs attention". Never colour alone; pair it with an icon or text (C20, C21 1.4.1).

## E. Accessibility (WCAG 2.2 AA) + plain language
23. Conformance target is WCAG 2.2 AA (C21). Run automated axe checks in CI, plus manual keyboard and screen-reader passes per release (L).
24. **Keyboard review queue:** J/K to move, A approve, E edit, X reject, ? for help. Shortcuts must be remappable or disable-able (WCAG 2.1.4). Focus moves predictably after an action (L).
25. Sticky table headers, toolbars and toasts must not fully cover the focused item (2.4.11) (C21).
26. Pointer targets are at least 24×24 CSS px or spaced equivalently. This matters for row icons in dense tables (2.5.8) (C21).
27. Pipeline/Kanban drag always has a non-drag alternative: "Move to stage" menu (2.5.7) (C21).
28. Chart lines, bars, focus rings and control borders reach 3:1 against neighbours, or the chart has visible value labels (1.4.11) (C22).
29. **Every chart has a "View as table" toggle.** Enable Recharts `accessibilityLayer`, and do not make tooltips hover-only (C22, C25, C28).
30. Data tables use real `<table>` semantics with `<th scope>` and a caption, and sortable headers that announce their state (L, WAI practice).
31. Forms do not ask twice for information already given (3.3.7). Login allows passkeys, magic links and paste in password fields (3.3.8) (C21).
32. **Plain language:** short sentences, no jargon in UI labels, "cannot" rather than "can't" in warnings, and agent notes in chunks (C32).

## F. IA, roles, approvals, notifications
33. **Roles per workspace** *(superseded in part by D80/D81: no send delegate; agency client founder is Owner, agency is Admin)*: Owner (the founder; approves every send), Admin (settings, members; can approve sends only if the Owner names them as a delegate, L), Member (research, draft, edit, mark "ready for founder"; cannot send), Viewer (read-only), Guest (single workspace, e.g. agency client founder who approves their own sends). Highest permission wins (C31).
34. **Workspace switcher** sits top-left, shows workspace name, colour and a text role badge (so colour is never the only cue, 1.4.1), and is reachable by keyboard shortcut. The current workspace is always visible in the page title (L).
35. **Explain hidden or disabled actions.** Show the control greyed with "Needs Member role — ask {Owner}" rather than hiding it, for discoverability (L). Disabled controls are exempt from contrast rules but must still be explained (C22).
36. **Viewer mode:** a full read-only dashboard with drafts redacted per Owner setting and a clear "View only" banner. "Ask agent", approve/reject/edit controls and review-health are hidden, not greyed. Viewers get an optional weekly digest (L).
37. **Approval routing by reversibility** (C15; roles L) *(see D80/D81: only the Owner approves sends; no delegate)*:
    - internal notes, research and drafts need no approval to create;
    - every send (first touch and follow-up) needs item-by-item approval by the Owner (or the client founder in agency mode, or a named delegate);
    - Members and first sales hires use "Propose for approval"; the item enters the Owner's queue marked "ready for founder";
    - every approval is logged (who, when, rule version) and exportable (AG-6 G13).
38. **Default notifications:** a digest at a user-chosen time (or 2–3 batches a day) (C29).
39. **Real-time only for:** positive reply, meeting booked/changed, meeting in 2 h with prep pack, opt-out received, send failure or bounce spike. Per-type toggles plus a "pause real-time, keep digest" option (L; C29's no-alerts group differed only on anxiety, on phones).
40. **Time-budget mode:** the user states minutes per day, and the queue is sized to the lower of that and the send cap (rule 13; L). The digest shows "today: ~12 min of review" (L).

## H. Sending compliance, LinkedIn and personas (added after audit)
41. **LinkedIn items:** "Approve" copies the text and opens the profile in a new tab; the founder sends by hand and clicks "Mark sent". The app never automates LinkedIn (AG-6).
42. **Opt-out:** detect opt-out replies ("remove me / stop / not interested / wrong person"), suppress the contact across all workspaces at once, send a real-time alert, show a 48-hour countdown until confirmed, and write an audit entry (AG-6 G21, G13). Every email carries a plain opt-out (AG-6 G23).
43. **Send meter:** a "today x of cap" meter in the queue header and Settings; the cap starts at 10/day and ramps to a hard 30/day; users can lower it, never raise it above 30 (AG-6 G5).
44. **E (enterprise/regulated):** approval audit log with CSV export; optional compliance-review step for factual claims before Owner approval; data retention and deletion settings; GDPR basics for EU/UK recipients (lawful-basis note, deletion and export requests). SSO and data residency are later (L).
45. **F (agency):** one workspace per client; the client founder approves sends as Guest; per-client caps and suppression; no data, drafts or lessons cross workspaces; per-client weekly report (L).
46. **G (first sales hire):** "Propose for approval" flow; account ownership with hand-off on reassignment; review-health visible to self and Owner only, stated on screen (L).
47. **D (non-technical solo founder):** every keyboard action has a visible button; plain-word labels for ranges and verdicts; a guided first week (one task per day, dismissible) (L).
48. **C (GTM operator):** saved views, filters and bulk triage for drafting and research, not for sending; "ready for founder" hand-off state (L).

## G. Recommended component + chart library
**Recommendation: shadcn/ui on Base UI (default) + shadcn Charts (Recharts v3) + TanStack Table** (C24–C26; choice = L).

| Option | Accessibility | Density control | License | Maintenance (npm 2026-12-01) | Fit for Claude Code |
|---|---|---|---|---|---|
| **shadcn/ui (Base UI or Radix)** | Built on accessible primitives (Base UI 1.9.0; Radix 1.8.1) | High: Tailwind, you own the code | MIT | CLI 4.23.1 on 2026-11-25; Base UI default since Jul 2026; Radix still supported (C24) | Best: copy-in code that Claude can edit; official agent skill for migration (C24) |
| Mantine 9 | Good built-in ARIA and keyboard support (vendor claim, not audited here) | Medium–high (size props) | MIT | 9.8.3 on 2026-11-28 | Good fallback: batteries-included, but CSS-in-library is less editable |
| Chakra UI 3 (Ark/Zag) | Good (state-machine primitives) | Medium; roomier defaults | MIT | 3.38.0 on 2026-11-03 | OK |
| Headless UI | Good but few components | You style everything | MIT | 2.2.10 on 2026-04-07; slower cadence | Too thin for a dense app |
| Tremor | Tremor Raw built on Radix (C27) | Dashboard-oriented | Apache-2.0 (npm pkg) | `@tremor/react` 3.18.7 last published 2025-01-13 (C26) | Borrow Tremor Raw patterns only; don't depend on the npm package |

**Charts: Recharts v3 via shadcn Chart** (recharts 3.11.3, 2026-11-29, MIT).
- It is what shadcn wraps, and `accessibilityLayer` gives arrow-key and screen-reader support (C25).
- Keyboard gaps were reported in 2024 (C28). Mitigate with rule 29 ("View as table") and avoid funnel and vertical charts for key data.

**Tables: TanStack Table 9.3.1 (MIT)** for headless sorting, filtering and virtualisation in the review queue and pipeline (C26).

**Why not the alternatives:**
- Mantine/Chakra add a second styling system on top of Tailwind.
- Headless UI lacks a table, combobox breadth and charts.
- The Tremor npm package looks stale since the Vercel acquisition (C26, C27).
