# UI copy history (archived 2026-12-01, D102): v2–v11 change tables and earlier rules. Current rules: docs/design/UI_COPY.md
> Purpose: how every word on the dashboard is written and layered, so a founder sees what to do in seconds and finds the reasons only when they want them · Load: warm (read before any screen, build prompt or copy review) · Updated: 2026-12-01 · Decisions: D89, D90 (v2 cuts visible words ~55%) · Applies to the dashboard only; outreach messages follow docs/playbooks/WRITING_STANDARD.md

## The idea: three layers
Everything is still there; only the first layer is always on screen.

| Layer | What it holds | How you reach it | Word budget |
|---|---|---|---|
| **1. Glance** | Label, number, status, one action | Always visible | ≤12 words per card |
| **2. Decide** | **Decision** (one short sentence) and **Evidence** (≤2 short facts, each with a source-and-date chip) | Visible on cards you act on | Decision ≤12 words; each fact ≤8 words |
| **3. Details** | Full evidence in sentences, the exact sequence, unknowns, how a number was worked out | "Show details" expands in place; ⓘ for definitions | No limit, short sentences |

## Why (research)
- **People scan; they rarely read.** Nielsen and Morkes found 79% of test users always scanned a new page, and only 16% read word by word. Concise text with about half the words scored 58% better on usability, and concise + scannable + objective together scored 124% better (NN/g 1997).
- **The first words carry the meaning.** Eyes fix on the first few words at the left of each line (F-pattern, NN/g 2006), and users typically see about 2 words of a list item (NN/g 2009) → put the verb or the fact first.
- **Hide secondary things, keep primary ones in view.** Progressive disclosure moves secondary material to a second layer, and whatever stays on the first layer tells users it matters (NN/g). It improves learnability, efficiency and error rate.
- **Tooltips are only for extras.** Never put information needed to complete the task in a tooltip (NN/g tooltip guidelines; Carbon, GNOME). So the "i" button only defines terms. Evidence you need to approve goes in "Show details", which opens in place.
- **Short sentences are understood.** Readers understand more than 90% at an average of 14 words per sentence, and under 10% at 43 words. GOV.UK's limit is 25 words.
- **A dashboard is read at a glance.** It must show what matters on one screen; the most important items are the largest and sit top-left (Few).
- Earlier project research agrees: AG-18 P1 "explain the decisions, hide the steps", P10 one question per screen, P11 first decision ≤10 s.

## Rules
1. **Layer 1 shows only:**
   - a label of 1–3 words
   - a number with its unit
   - one status line of ≤6 words
   - one action
   Nothing else. No explanation sentences on glance cards.
2. **Lead with the important word.** Put the verb first in decisions ("Contact…", "Reply…", "Close…"). Put the fact first in evidence ("Hiring a second ops analyst"). Write numbers as numerals.
3. **Labelled Decision and Evidence stay (D89), but short.**
   - The Decision is one sentence of ≤12 words.
   - Evidence shows at most 2 facts of ≤8 words. Each fact has a chip with source and date, such as `Job post · 20 Nov`.
   - Any further facts, unknowns and the full sequence go under **Show details**.
4. **"Show details" is a disclosure, not a tooltip.**
   - It is a button that expands the card in place and announces "expanded" or "collapsed" (`aria-expanded`).
   - It is always used for evidence and plans, because you need them to approve.
5. **The ⓘ button only defines terms, and you never need it to act.**
   - Every glance card gets one ⓘ that says what the bucket is and what happens next (M45).
   - Use it on scores and metrics too, such as "Fits 8 of 10", "Days in stage" or "Prep ready".
   - Its text is 1–2 sentences, ≤35 words.
   - It opens on click, tap, hover and focus, and closes with Esc (WCAG 1.4.13). The target is 24×24 px.
   - If the term is obvious from its label, there is no ⓘ.
6. **Short, not shorthand.**
   - Visible phrases are complete and readable on their own, for example "Hiring a second ops analyst" or "1 needs your reply".
   - Never chain fragments with "·" or arrows. The only exception is the source chip.
   - Never use internal codes such as F-, D-, R-, AG- or L.
   - An abbreviation is fine only if it is common (ICP after first explanation in onboarding, ops, CRM).
7. **Buttons are 1–3 words, verb first, and specific to the card.** Write "Approve sequence", "Edit", "Skip" or "Review 5". Sending actions confirm what goes to whom inside Show details.
8. **Status words are fixed**: Ready, Needs you, Waiting, Paused, Stopped, Done. Each always comes with a color and an icon.
9. **One idea per card, and one primary (blue) button per card.**
10. **Write for the founder's goal.** The goal is getting customers, so every visible word must help decide or act. If it doesn't, move it to Layer 3 or cut it.
11. **Say it once (D95).**
   - Each fact appears in exactly one place on screen. "Show more" layers add new information and never restate what is already visible.
   - Facts with the same shape go in a structured row (who, plus numbers with labels), not in a sentence.
12. **Round 0 wording (D99).**
   - Fit always reads "Meets 8 of 10" (never "8/10" or "fits").
   - Buttons: "Approve", "Show sequence", "Later" and "Send to {Owner}".
   - Status words: Ready, Needs you, Waiting, Paused, Stopped, Stalled, Done.
   - "·" only inside chips and source tags, never in descriptions.
   - Plain-language mode is on by default for "No customers yet" or services founders: "follow-up emails" not "sequence", "daily limit" not "cap", "recent news" not "trigger", "customer type" not "segment".
   - Copy names the approver ("Dana approves each account once; each reply separately; any reply stops the sequence").
   - Judgment numbers say "our estimate", never "L".
13. **v7 serif proposal rejected (D94):** no serif or italic type.

## Audit of the current preview (M44)
The 2026-12-01 preview showed **228 visible words**. The new version shows **≈105** (about 55% fewer), with the same information reachable.

| Element | Before | Action | After |
|---|---|---|---|
| Glance card sentences ("Each one meets at least 7 of the 10 criteria…") | 1 sentence per card, 12–16 words | **Hide** (ⓘ or details) | Status of ≤6 words: "Fit 7+ of 10" |
| Glance card labels | "Meetings in the next day" | **Shorten** | "Meetings today" |
| Reply status | "One reply needs your answer today." | **Shorten** | "1 needs you" with an amber dot |
| Account fit line | Full sentence with "Ideal customer profile (ICP) fit…" | **Shorten + reorganize** into a chip by the company name | `Fits 8 of 10` ⓘ |
| Decision | 43 words (who, what, how many, LinkedIn) | **Shorten**, and move the sequence detail to details | "Contact their head of ops this week." |
| Evidence | 2 full sentences + 2 source sentences (≈45 words) | **Shorten**; sources become chips | "Hiring a second ops analyst" `Job post · 20 Nov` |
| Sequence, unknown criterion, full evidence | Visible | **Hide** in Show details | One "Show details" button |
| Buttons | "Approve this sequence / Edit the emails / Skip this account" | **Shorten** (the card gives context) | Approve sequence · Edit · Skip |
| Pipeline column "Where it stands" | Long cells | **Shorten + reorganize** | Stage · Next step · Days |
| Stalled row advice | Sentence in the table | **Hide**; one action button | `Stalled` chip, with a "Suggest next step" button |
| Font note at the bottom | Visible | **Remove** (designer info, not founder info) | — |
| ⓘ on "Accounts to approve" and "Replies" | Explains what the bucket does | **Keep** (restored in M45; it adds what happens next, not the label) | ⓘ on every glance card |

## Patterns

### Glance card
```
APPROVE              ⓘ (only if needed)
5
Fit 7+ of 10
[Review 5]
```

### Account card
```
Example Co.                          [Fits 8 of 10 ⓘ]
DECISION   Contact their head of ops this week.
EVIDENCE   Hiring a second ops analyst          Job post · 20 Nov
           Uses your best customers' billing tool    Docs · 28 Nov
[Approve sequence] [Edit] [Skip]        Show details ▾
```
**Show details** expands to:
- **What we'll send:** "4 emails over 15 days to Jane Doe, Head of Operations. You'll press Send on 2 LinkedIn messages."
- **All evidence**, as full sentences with links.
- **Unknown:** "We couldn't confirm their budget."

### ⓘ example (Fits 8 of 10)
"How many of your 10 criteria we confirmed with a dated source. Unknown means no source either way."

## Review checklist (every build prompt and copy review)
- [ ] Every glance card is ≤12 words; every Decision is ≤12 words, verb first; every visible evidence fact is ≤8 words with a source chip.
- [ ] Nothing needed to approve or send lives only in an ⓘ, and evidence and plans sit under Show details.
- [ ] No ⓘ only repeats its label: each one adds what the item is or what happens next.
- [ ] Phrases read as complete thoughts; there are no fragment chains or internal codes.
- [ ] There is one primary button per card.
- [ ] A 5-second test on Today (AG-18 P12): 4 of 5 testers can say what to do first.

## v3 candidate (M45): the second assessment, now in style-preview-v3.html for comparison with v2
| # | Change | Why |
|---|---|---|
| 1 | **Order by urgency.** "Needs you (3)" lists the most urgent first (replies, then meetings, then approvals). The urgent card has an amber edge, and only it has the blue button. | AG-18 P10 Today order; Few: the most important item is most prominent |
| 2 | **Goal bar**: "Meetings this week: 2 of 3", top right | Keeps every action tied to your goal of getting customers; one glance shows if you're on track |
| 3 | **"Since yesterday"** line under the title | AG-18 P11 makes returning cheap; you see what changed without opening anything |
| 4 | **Status icons** with the status words (!, ✓, clock, stopped) | The meaning shows without reading; color is never the only signal (WCAG 1.4.1) |
| 5 | **Meeting time** on the card ("2:00 pm, prep ready") | It answers "when?" without a click |
| 6 | **Review queue**: "Approve · 1 of 5" with ← → and the keyboard keys A / E / S | Fast batch review; you always know how many are left |
| 7 | **Fit squares**: 10 small squares (filled = met, striped = unknown), next to "Fits 8 of 10" | The score reads as a shape; the text stays for screen readers |
| 8 | **Recipient line** "To: Jane Doe, Head of Operations" | Who receives it is essential to approve, so it is never hidden |
| 9 | **Source chips** sit beside their fact, show age ("11 days ago", exact date on hover) and open the source | Freshness is easier to judge as an age; chips beside their fact group together (proximity) |
| 10 | **Pipeline**: stalled deals first, a status icon, numbers right-aligned, dates with weekday | Problems surface first; numbers compare down the column |
| 11 | **Bug fix**: "Show details" content was showing even when collapsed. A global `[hidden]` rule now hides it | Disclosure now works as designed |
Visible words: v2 ≈105, v3 ≈135. The extra words are the goal, the since-yesterday line, the recipient and the meeting time, each of which saves a click.

## v4 (M46): v3's structure, calmer
| Change from v3 | Why |
|---|---|
| Removed the fit squares from the approval card | Alicia: they read as a progress bar; the "Fits 8 of 10" chip and its ⓘ carry the meaning |
| **One left edge.** Decision and Evidence labels now sit above their text, not in a side column, so the company name, labels, sentences, facts and buttons all start at the same left line. Table cells align with the card edge too | Alicia: text didn't align with the rest of the block; a single alignment line is easier to scan (F-pattern, left edge gets the fixations) |
| The recipient moved into the Decision: "Contact Jane Doe, Head of Operations, this week." | Same message, one line fewer |
| Removed the "Since yesterday" line | It repeated what the cards already show |
| Removed the review arrows and the A / E / S key badges, keeping "1 of 5" | Visual noise; Approve and Skip already move to the next account. Shortcuts stay available and are listed in Help |
| Kept: urgency order, the orange edge on the most urgent card, the goal bar, the status icons, an ⓘ on every glance card, aged source chips beside facts, the stalled-first pipeline | The parts Alicia liked in v3 |
Visible words: v2 ≈105, v3 ≈135, v4 ≈120.

## v5 (M47): easy to find what matters
Research used:
- **Visual hierarchy:** size, weight, contrast and grouping rank what's important (NN/g); lower the contrast of secondary items.
- **Layer-cake scanning:** clear, bold section headings are the most effective way people scan (NN/g eyetracking).
- **Common region:** items inside a shared box or background are read as one group (NN/g).
- **Spotted pattern:** bolded key words catch the eye.

| Change from v4 | Why |
|---|---|
| Section headings outside the cards: **Needs you**, **Review accounts (1 of 5)**, **Pipeline**, in bold at 18px | Layer-cake scanning: your eye can jump heading to heading |
| Company name larger and bold (24px, 600) | It's the first thing to anchor on |
| **Decision in a tinted box with a blue left bar**, bold 18px sentence | The one thing to do is the most striking thing on the card (common region plus contrast) |
| Evidence facts get green ticks, with the key words bolded ("Hiring a **second ops analyst**") and the source tag right beside them | The ticks say "confirmed"; the bold words can be read on their own (spotted pattern) |
| Actions in a grey footer strip across the card | The buttons read as one group, separate from what you're reading |
| "Fits 8 of 10" tag in blue tint | It ties to the Decision color and is quick to find top right |
| Pipeline company names bold; the "i" sits next to the heading | Rows are scanned by company first |
| Status lines a little bolder (500) | The status is readable without leaning in |
Visible words are about the same as v4 (≈120). The change is emphasis, not more text.

## v6 (M48): no left bars
| Change from v5 | Why |
|---|---|
| Removed the thick orange left edge on the Replies card. The card now has a thin amber border all round and a small amber **"Do first"** pill next to its label | Alicia disliked the bar. A pill names *why* it stands out in words, and the full border keeps it one shape |
| Removed the blue left bar on the Decision. It is now a fully rounded tinted box led by a round blue **arrow badge** (→ = "your next move") | It still pops through color, shape and an icon, without the heavy line |
| Everything else is unchanged from v5 | Alicia liked the rest |

## v7 (M49): a designed product, not a template
The direction is a **precision instrument with an editorial voice**:
- quiet paper and ink
- one electric-blue accent
- a serif for the moments that matter
- mono for data
Nothing here is copied from another product.

| Change from v6 | Why |
|---|---|
| **Left navigation rail** (Today, Accounts, Meetings, Settings, with counts; stage badge at the bottom) and a placeholder name "Outbound" | It reads as a real product. The three screens and the gear match D84 |
| **Editorial headline:** a "Tuesday · 1 December" mono eyebrow above "Today, *3 things.*" in a serif | One line tells you the date and the workload, and the serif gives the page a voice |
| **Big serif numerals** (2, 1, 5) and fit as "8/10" | The numbers become the visual anchor and are distinctive at a glance |
| **"Needs you" as one joined strip** with hairline dividers, numbered 01 / 02 / 03 in urgency order | It's one object instead of three floating boxes, and the numbers make the order explicit |
| Urgent cell: a soft amber wash, a "Do first" pill with a gently pulsing dot, and the only blue button | It pops without any side bar. The pulse stops if reduced motion is on |
| Other actions are text links with an arrow ("Open prep →") | Only one button competes for attention |
| **Decision as a dark panel**: "Decision · your next move", a serif headline "Contact Jane Doe *this week*", one sub-line, and the Approve/Edit/Skip buttons inside it | The decision and the action to take sit together (proximity), on the highest-contrast surface on the page |
| **Evidence as numbered rows** (01, 02) with hairline dividers, bold key words and a bordered source chip with a green "verified" dot and age | Reads like a short, checkable list |
| Company identity row: initials tile, name, a "Billing software · 40 people" eyebrow | You know who it is before reading anything else |
| "Next: Sample Labs" in the card footer | The queue's momentum is visible without arrows |
| **Pipeline stage track:** 4 small segments per deal (red when stalled) and red day counts past the stall limit | Shows where each deal stands as a shape. This is optional, because Alicia disliked the fit squares on the approval card |
| **Texture and motion:** a faint dot grid in the header and Decision panel; staggered fade-up on load; arrows nudge on hover | Depth and polish without clutter, and all of it respects reduced-motion |
| **Fonts (proposal):** Geist (UI text), Instrument Serif (headline, numerals, decision), JetBrains Mono (labels and data), all open-licensed | Inter is the generic default; this pairing gives the product a recognizable voice. tokens.css changes only if Alicia approves |

## v8 (M50): no italics, the next card is visible, and a daily tip
| Change from v7 | Why |
|---|---|
| **No serif and no italic type anywhere.** The headline, the big numbers, the fit score and the Decision use Geist with tight letter-spacing (−0.04 to −0.05em), weight 400, or 600 for the Decision | Alicia dislikes cursive, especially on a decision. It also follows the source site's grotesk headline style |
| **Header:** "3 things need you today." with "today." in grey, then a **Tip of the day** card: a bulb icon, one sentence tied to today's top item ("…Answer Jane first.") and a source chip | The header changes daily and points at your first action (feature F-S1-14) |
| Removed "Most urgent first" and "Stalled first" | The order already shows it (numbers 01–03, stalled at the top) |
| **Approval card as a deck:** the next account peeks out under the current card ("Up next · Sample Labs · 7/10 →"), with a second sliver behind it. Approve or Skip slides the card away and the next one rises. The count "1 of 5" is beside the heading | Alicia wants it obvious that a next card exists. A physical stack signals "more to come" without a progress bar |
| **Decision panel in two styles, Light and Dark.** A preview toggle above the card switches between them. Light is a soft blue tint with ink text; Dark is near-black with white text. Both keep the Approve, Edit and Skip buttons inside | Alicia can't tell yet whether she likes black, so she compares the two in place |
| The decision headline drops the company-voice "your next move" and keeps the plain label **Decision** | Fewer words; the label already says it |

## v9 (M51): the Decision, organized once
| Change from v8 | Why |
|---|---|
| Removed the "3 things need you today." headline. The header is now just the date, the Tip of the day and the weekly goal | Alicia didn't want it; the Needs-you strip already shows the count |
| **The Decision panel is now three rows, each saying something different:** (1) the action headline, "Reach out this week"; (2) a **person row** with a round initials avatar, the name and the title, plus three labelled numbers: **Emails 4 · LinkedIn 2 (you send) · Over 15 days**; (3) Approve, Edit, Skip | The old sub-line packed who, how many and how long into one sentence. As labelled values, each is found in one glance (key–value layout), with thin dividers between the rows |
| The unknown criterion moved into the Evidence list as a grey row with an "Unknown" chip ("03 Budget · Unknown") | It sits with the other criteria, once |
| **"Show details" became "Show sequence"**. It now opens only the step-by-step plan (Day 1 email "The second ops analyst role", Day 2 LinkedIn connection note…) | Nothing repeats. The plan summary is in the panel and the plan detail is in the drawer |
| Smaller dot texture in the Decision corner | It no longer touches the numbers |

## v10 (M52): light, calm, trustworthy
Alicia's answers:
- She prefers **light** (easier to read; dark felt too heavy and serious).
- The decision should feel **calm and trustworthy**.
- She likes **Notion's** feel.
- She likes the **pipeline stage bars**.

| Change from v9 | Why |
|---|---|
| The Light/Dark toggle is removed; the Decision panel is **light only** | Alicia's choice |
| The Decision panel is now a quiet cool-grey box (#f6f7fb) with a soft border. The texture is gone, blue appears only in the arrow, the avatar initials and the Approve button, and Edit/Skip are white | Calm and trustworthy means low saturation, no decoration, and one clear accent for the single action. This follows Notion's soft callout boxes |
| Softer card shadow | Less visual weight overall |
| Pipeline stage bars kept | Alicia likes them |

## v11 (M53): stronger evidence and bulk approve
| Change from v10 | Why |
|---|---|
| The Evidence section becomes **"Why we think they need you"**: a one-sentence bold hypothesis, then three sourced rows: **Why them** (fit or pain), **Why now** (a fresh trigger) and **Why you** (your matching proof) | That's the classic case for a sales conversation in three questions (fit, timing, proof), and each row has a source chip. An account cannot reach the queue without a sourced Why them and Why now |
| **"All 10 criteria (8 confirmed)"** drawer: every criterion with ✓ and its source, or ? Unknown | The full research is one click away and is never repeated on the card |
| **"Approve all 5 →"** next to the heading opens a summary (5 people, 20 emails, 10 LinkedIn messages you send, starting today within your daily cap). Unusual accounts are held back for a look, so the button reads "Approve 4" | Supports the numbers game while keeping your one-click approval, which is the human approval you required for every send |
