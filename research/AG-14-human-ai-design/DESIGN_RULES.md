# AG-14 Design Rules — review-first AI outbound + meeting-to-close dashboard
> Serves: R1, R2, R29, R30, R33 · Run: 2026-11-30 · Claim IDs refer to AG-14 FINDINGS (AG-7 C# where noted). "L" = judgment.

## A. HAX-derived rules (C1, C2; mapping to this product = L)
| HAX | UI rule for this product |
|---|---|
| G1 Make clear what it can do | A first-run "What the agent does / never does" card: finds accounts, drafts, books. It never sends email without approval and never sends LinkedIn at all; the founder sends LinkedIn by hand. |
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
| G16 Convey consequences | Before approval show who receives it, when, from which mailbox, and whether it can be undone (unsend window), plus remaining daily send cap. |
| G17 Global controls | Workspace-level pause-all-sending, daily caps, tone defaults, and do-not-contact lists, visible in one Settings → Agent page. |
| G18 Notify about changes | A changelog of agent and model or learning changes appears in the digest; "What changed" badge on affected drafts. |

## B. PAIR-derived rules (C3, C4, C5)
1. Use progressive disclosure for explanations. The summary line is always visible; detail opens on demand (C4).
2. When data is missing, say so and hand the judgment back: "I couldn't find recent funding news; check before mentioning growth" (C5, C10).
3. Add explanation detail as stakes rise. Pipeline-stage objection and proof suggestions for late-stage deals show full sources; early drafts show a summary (C5).
4. Give a recovery path for every AI error: Undo, Report wrong fact, Teach the agent (C5).
5. Explain data use at onboarding: which sources are searched, what is stored, and how to delete it (C5).

## C. Trust, sources, uncertainty, errors, undo
6. **Claim-level sourcing.** Each factual sentence in a draft or brief links to a source snippet with title, date and URL, previewed on hover or focus (C8, C9). Never show a source count badge on its own.
7. **Unsourced fact = "Unverified" chip.** Sending needs an edit or explicit acknowledgement. Use this forcing function only on factual lines, not tone (AG-7 C24).
8. **No numeric AI confidence or "match score %"** (C6, C9, C12). Use categorical evidence strength (Strong: 2+ independent sources / Some: 1 / None), and say what the user should do at each level (C4).
9. **First-person uncertainty in agent notes:** "I couldn't confirm…" (C10).
10. **Highlight likely-edit spans** (personal facts, numbers, names, claims about the prospect), not model-uncertain tokens (C11).
11. **Undo over confirm** for reversible actions (archive, reject, edit, stage change), using a toast with undo for at least 10 s (L). Use explicit confirmation plus an unsend window only for irreversible actions: sending, booking (C15).
12. **Review-health panel:** per-user accept-as-is %, edit %, reject %, median seconds per review, oldest queued item age (C13, C15). Nudge, never block, when accept-as-is is above 90% and review time is falling (threshold L).
13. **Cap the daily queue** to what the user can review in their stated time budget. Throttle generation rather than letting the backlog grow (C14, C15).
14. **Keep rejected drafts** in a filterable "Rejected" view to reveal agent drift (C15).
15. **Test every mitigation** (labels, warnings, forced checks) with 5+ users before rollout. Mitigations can backfire (C12).

## D. Metrics display (small samples)
16. **Lead with counts:** "3 of 40 replied", with the rate secondary (C18).
17. **Too early to tell:** below 20 sends or 5 events in the cell, show the counts and "Too early to tell" instead of a % or trend arrow (L thresholds).
18. **Show a plain-language range by default:** "likely 3–20%". Use a Wilson interval (C33, L). Show uncertainty by default rather than on request (C16, C17).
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
33. **Roles per workspace:** Owner, Admin, Member (approve and send), Viewer (read-only), Guest (single workspace, e.g. agency client). Highest permission wins (C31).
34. **Workspace switcher** sits top-left, shows workspace name, colour and role badge, and is reachable by keyboard shortcut. The current workspace is always visible in the page title (L).
35. **Explain hidden or disabled actions.** Show the control greyed with "Needs Member role — ask {Owner}" rather than hiding it, for discoverability (L). Disabled controls are exempt from contrast rules but must still be explained (C22).
36. **Viewer mode:** a full read-only dashboard with drafts redacted per Owner setting and a clear "View only" banner (L).
37. **Approval routing by reversibility and blast radius** (C15):
    - internal notes need no approval;
    - drafts need Member approval;
    - first-touch sends to a new domain, or more than N sends per day, need Owner or Admin approval (agency mode);
    - irreversible actions are always gated item by item.
38. **Default notifications:** a digest at a user-chosen time (or 2–3 batches a day) (C29).
39. **Real-time only for:** positive reply, meeting booked/changed, meeting in 2 h with prep pack, send failure or bounce spike. Per-type toggles, never a single "all off" (C29, C30, L).
40. **Time-budget mode:** the user states minutes per day, and the queue is sized to that (C13, C14). The digest shows "today: ~12 min of review" (L).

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
