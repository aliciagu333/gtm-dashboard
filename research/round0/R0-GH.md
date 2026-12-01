# R0 expert review: archetypes G (first sales hire) and H (read-only stakeholder) + accessibility

## Summary
1. There is no role layer in DESIGN_V2 or v11: no role badge, no "View only" banner, no Member action ("Send to {Owner}") and no Viewer home. G and H are effectively undesigned.
2. G fails T3: the only paths shown are Approve and Approve all, and the propose flow (FL-04) never moved to per-account approval.
3. For H (T2, T4, T5 apply), Viewer redaction hides the reasoning and the kit, and lessons exist only in email.
4. Accessibility:
   - Ghost buttons show no focus.
   - `--ink-3` text fails contrast (3.06–3.36).
   - The focus ring is 1.83:1.
   - "Up next" fails Label in Name.
   - Navigation disappears at 320 px, and several rows overflow.
5. PERMISSIONS, DESIGN_RULES, IA, FLOWS and TEST_PLAN still describe item-by-item approval, Pipeline/Lessons pages and a "Viewing as" switch.

## Predicted task success
| Task | G | H |
|---|---|---|
| T1 | Hint | N/A (accepting the invite and digest opt-in are undesigned) |
| T2 | Unaided (no Mine/All filter) | Fail as specced (Viewer gets no reasoning) |
| T3 | Fail | N/A; the "how's it going" substitute gets a hint |
| T4 | Unaided | Fail for a co-founder who attends calls; Unaided for an investor |
| T5 | Hint | Hint |

## Issues
| ID | Sev | Who | Task | Location | Problem | Fix |
|---|---|---|---|---|---|---|
| R0-GH-01 | critical | G | T3 | Deck actions, #bulk, Reply | No Member action | Member: "Send to {Owner} →"; Approve all greyed "Only {Owner} approves sends"; "Draft reply for {Owner}" |
| R0-GH-02 | critical | G | T3 | FL-04 item-level | No feedback or return path after proposing | Toast; "Waiting for Sam (3)" group with ages; "Returned: {note}" at the top |
| R0-GH-03 | critical | H | all | — | No Viewer home | "View only" Today: banner, glance, pipeline, latest lessons, no deck |
| R0-GH-04 | major | G,H | all | Header/rail | No role or workspace badge | "Workspace · Member" text badge in the rail and title |
| R0-GH-05 | major | Owner←G | T3 | #bulkp | Bulk could release copy G edited | Hold back items edited by others; tag "Edited by Alex · see changes" |
| R0-GH-06 | major | G | T3 | Tip, replies | Reply bottleneck invisible to G | "Sam notified · waiting 40 min"; real-time Owner alert |
| R0-GH-07 | major | H | T2 | IA SCR-13 | Hiding reasoning hides the why | Viewers see hypothesis and Why rows; redact only drafts and reply bodies |
| R0-GH-08 | major | H | T4 | PERMISSIONS | Co-founder can't prepare for calls | Owner toggle per Viewer "Can read meeting kits" |
| R0-GH-09 | major | G,H | T5 | DESIGN_V2 lessons | Lessons are Owner-email only | Weekly email to every role; Keep/Undo Owner-only; "Suggest to {Owner}"; Lessons spot in Accounts |
| R0-GH-10 | major | G | T2,T3 | Accounts, Today | No owner filter | Mine/All toggle, default Mine for Members |
| R0-GH-11 | minor | G | T1 | Settings → Advanced | Roles and own voice buried | 3-step join for invited users |
| R0-GH-12 | minor | G,H | all | ⓘ copy | Assumes the Owner is reading | Role-aware copy |
| R0-GH-13 | critical | a11y | T3 | :focus-visible vs .btn.ghost | Ghost buttons get no focus | `.btn:focus-visible{outline:2px solid var(--blue);outline-offset:2px}` |
| R0-GH-14 | major | a11y | all | Focus box-shadow #1201ff47 | 1.83:1 | Solid blue outline |
| R0-GH-15 | major | a11y | all | --ink-3 #8b8c91 | Fails as text (3.06–3.36); rail counts at opacity .7 | --ink-3 #68696e (5.0–5.5); no opacity |
| R0-GH-16 | major | a11y | T3 | .peek.p1 | Label in Name; advances silently | Visible "Later"; name includes it |
| R0-GH-17 | major | a11y | all | <860px | Navigation removed; overflow at 320px | Top or bottom bar; wrap rules ≤480px |
| R0-GH-18 | major | a11y | T3 | #card aria-live | Re-announces the whole card; no confirmation | role="status" line plus Undo |
| R0-GH-19 | minor | a11y | all | .info JS | Enter closes the tip opened on focus; no describedby | Toggle on click; aria-describedby |
| R0-GH-20 | minor | a11y | T3 | #bulk | Focus not moved or returned | Focus the h3; return focus on Cancel/Esc |
| R0-GH-21 | minor | a11y | T2 | Pipeline role=table | Misaligned when narrow; "Days" ambiguous | Native table that stacks; "Days in stage" |
| R0-GH-22 | minor | a11y | all | .ar, .av, meter | Read out twice | aria-hidden |
| R0-GH-23 | minor | a11y | all | .info 22px | Passes only via the spacing exception | 24×24 |
| R0-GH-24 | minor | a11y | — | Transitions | Move under reduced motion | transition:none |
| R0-GH-25 | minor | a11y | T2 | Chips | Not real links; vague names | Real links "Source: job post, 11 days ago" |
| R0-GH-26 | minor | all | T2 | "8/10" | Reads as a score | "Meets 8 of 10" |
| R0-GH-27 | minor | a11y | — | Page | No h1; amber on hover tint 4.34 | Hidden h1 "Today"; lighter tint |

Passing pairs: ink 18.3–19.7; ink-2 6.68–7.32; blue 7.16–8.49; white on blue 8.49; amber 5.02 (4.58 on tint); green 5.47; red 5.74; tip 17.71.

## Doc contradictions
- **PERMISSIONS:** item-by-item approval; no bulk row; Pipeline/Lessons pages.
- **DESIGN_RULES:** r37 item by item; r33 Admin delegate; r35 example wording.
- **IA:** 7 pages; SCR-37 Viewer home; SCR-15/20 orphaned.
- **FLOWS:** FL-04 item-level; FL-08/FL-10 in-app Lessons.
- **TEST_PLAN:** "screens 1–5"; "Viewing as".
- **v11 vs DESIGN_V2:** Pipeline placement; cards; stage chip; next 24h.
- **Fonts/colors:** STYLE_TOKENS/D88 Inter, #dc2626, #6b7280 vs v11 Geist, #c81e1e, #8b8c91; UI_COPY v7 still proposes the serif.

## Needs real users
Whether G accepts propose-then-wait; Owner approval latency; what H wants (Today or email); greyed controls as helpful or patronising; discovery of Lessons; screen-reader experience of the deck; whether Owners bulk-approve G's work unread.
