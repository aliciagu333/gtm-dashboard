# Interface writing standard (UI copy)
> Purpose: how every word on the dashboard is written and layered, so a founder sees what to do in seconds and finds the reasons only when they want them · Load: warm (read before any screen, build prompt or copy review) · Updated: 2026-12-01 · Decisions: D89, D90, D95, D99, D102 · Dashboard only; outreach messages follow docs/playbooks/WRITING_STANDARD.md · History of versions v2–v11: design/archive/UI_COPY_HISTORY.md

## 1. Three layers
Everything is still available; only Layer 1 is always on screen.

| Layer | What it holds | How it's reached | Word budget |
|---|---|---|---|
| 1. Glance | Label, number, status, one action | Always visible | ≤12 words per card |
| 2. Decide | **Decision** (one sentence) + labelled evidence rows with source chips | Visible on cards you act on | Decision ≤12 words; each fact ≤8 words |
| 3. Details | Full sequence bodies, all 10 criteria, full evidence, how a number was worked out | "Show sequence" / "All 10 criteria" expand in place; ⓘ for definitions | Short sentences, no limit |

## 2. Why (research)
- **People scan.** In NN/g's study, 79% of users always scanned a page and only 16% read word by word. Concise + scannable + objective text scored 124% better on usability (NN/g 1997).
- **The first words carry the meaning.** Users mostly see the start of each line and about 2 words of a list item (F-pattern, NN/g 2006/2009).
- **Progressive disclosure.** Whatever stays on the first layer signals that it matters (NN/g).
- **Tooltips hold extras only.** Nothing needed to complete a task goes in a tooltip (NN/g; Carbon).
- **Short sentences are understood.** About 14 words per sentence gives more than 90% comprehension; GOV.UK caps sentences at 25 words.
- **Hierarchy and grouping.** Size, weight and contrast signal importance. Clear headings support layer-cake scanning. A shared box reads as one group (common region) (NN/g).

## 3. Rules
1. **Glance cards** show a label (1–3 words), a number with its unit, one status line (≤6 words) with an icon, one action and one ⓘ.
2. **Lead with the important word.**
   - Decisions start with a verb ("Reach out this week").
   - Evidence starts with the fact ("Hiring a second ops analyst").
   - Numbers are written as numerals.
3. **Judged items have labelled parts.**
   - Accounts: **Decision**, then "Why we think they need you": a hypothesis sentence, then Why them / Why now / Why you. At pre-seed, Why you becomes "What you'd build together", and "What argues against" is added.
   - Replies: Decision, their message, draft.
   - Meetings: "Say this", then background.
   - Last week: what changed, and why we think so.
4. **Say it once.**
   - Each fact appears in exactly one place.
   - Opening something adds new information and never restates what is visible.
   - Facts with the same shape go in a structured row (who, plus labelled numbers), not in a sentence.
5. **Disclosures, not tooltips, for anything needed to decide.**
   - "Show sequence" and "All 10 criteria" expand in place and use `aria-expanded`.
   - The ⓘ only defines terms or says what a bucket is and what happens next.
   - Every glance card has one ⓘ, and so do non-obvious metrics. It holds 1–2 sentences (≤35 words), opens on click, tap, hover or focus, closes with Esc, and is at least 24×24 px.
   - No ⓘ just repeats its label.
6. **Short, not shorthand.**
   - Phrases are complete thoughts.
   - "·" is used only inside chips and source tags.
   - No internal codes (F-, D-, R-, AG-, "L").
   - Judgment-based numbers say "our estimate".
   - Abbreviations are spelled out on first use.
7. **Fixed wording.**
   - **Fit:** "Meets 8 of 10" (never "8/10", "fits" or a %). Pre-seed adds "Required 3 of 3".
   - **Buttons:** Approve · Edit · Skip · Later · Show sequence · All 10 criteria · Send to {Owner} · Approve all N · Mark sent · Copy message and open LinkedIn. Buttons are 1–3 words, verb first, and specific to their card.
   - **Status words:** Ready, Needs you, Waiting, Paused, Stopped, Stalled, Done. Each always comes with its color and icon.
   - **Time labels:** "Next 24 hours" (not "today"); "Days in stage".
8. **One primary (blue) button per screen region.** Only the most urgent card in a strip gets it; others use text links with →.
9. **Name the approver in role-aware copy**, for example "Dana approves each account once; each reply separately; any reply stops the sequence."
10. **Plain-language mode** is on by default for "No customers yet" or services founders, and can be changed in Settings:

    | Default word | Plain word |
    |---|---|
    | sequence | follow-up emails |
    | cap | daily limit |
    | trigger | recent news |
    | segment | customer type |
    | pipeline | deals |
11. **Tone.**
    - "You" is the founder; "we" is the dashboard's agent.
    - Use plain words, with no hype and no false certainty.
    - Never show an AI confidence number.
12. **Write for the goal:** getting customers. A word that doesn't help the founder decide or act moves to Layer 3 or is cut.

## 4. Patterns (current, matching style-preview-v11.html and SCREENS_SPEC)
**Glance cell**
```
01  REPLIES  [Do first]                        ⓘ
2
! 1 needs you · Jane Doe replied 40 min ago
[Review reply →]
```

**Account card**
```
EC  Example Co.  Billing software with about 40 people     Meets 8 of 10 ⓘ
┌ DECISION ─────────────────────────────────────────────┐
  Reach out this week
  (JD) Jane Doe, Head of Operations   EMAILS 4 · LINKEDIN 2 (you send) · OVER 15 days
  [Approve →] [Edit] [Skip]
└───────────────────────────────────────────────────────┘
WHY WE THINK THEY NEED YOU
Their billing work is outgrowing their team.
WHY THEM  Uses the same billing tool as your 2 best customers   [Docs · 3d ago]
WHY NOW   Hiring a second ops analyst for billing               [Job post · 11d ago]
WHY YOU   You cut billing errors 40% for a team this size       [Case study · anonymized]
All 10 criteria ▾                                   Show sequence ▾
```
After Approve, the status line reads: "Approved. First email Thursday 9:10 am their time to Jane Doe. Undo."

**ⓘ examples**
- **Meets 8 of 10:** "How many of your 10 criteria we confirmed with a dated source. Unknown means no source either way. Set from your setup answers; edit in Rules."
- **Approve:** "New accounts our research found. You approve each account's emails and LinkedIn messages once; each reply separately. Any reply stops the sequence."

## 5. Before → after
| Before | After |
|---|---|
| "Hiring ops analyst (job post, 11-20) · same stack as 2 best customers" | Two rows: "Hiring a second ops analyst" [Job post · 11d ago]; "Uses the same billing tool as your 2 best customers" [Docs · 3d ago] |
| "8/10 · 1 unk" | "Meets 8 of 10" ⓘ (unknowns listed in All 10 criteria) |
| "VP Finance, four emails over 15 days once you approve." | Person row + labelled numbers (Emails 4 · LinkedIn 2 · Over 15 days) |
| "Stalled · no reply 10d" | "Stalled: no dated next step for 12 days" + [Suggest next step] |

## 6. Review checklist (every build prompt and copy review)
- [ ] Glance cards ≤12 words; Decision ≤12 words, verb first; each evidence fact ≤8 words with a source chip.
- [ ] Every fact appears once; disclosures add, never repeat.
- [ ] Nothing needed to approve lives only in an ⓘ.
- [ ] Fixed wording, status words and plain-language mode followed.
- [ ] No internal codes, no "·" chains outside chips, no AI confidence numbers.
- [ ] One primary button per region; role-aware copy names the approver.
- [ ] 5-second test on Today: 4 of 5 testers can say what to do first.
