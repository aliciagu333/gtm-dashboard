# AG-14 Human-AI interaction + design foundations — Findings
> Serves: R1, R2, R29, R30, R33 · Run: 2026-11-30 · Calls used: ~44/45 web + npm registry metadata

## Conclusions

1. **Use HAX and PAIR as the UI spec, organised by the four HAX phases** (C1, C2, C3, C5). The phases are initially, during interaction, when wrong and over time.
   - All 18 HAX guidelines apply to an AI that researches, drafts and suggests changes. The most important are G2 (say how well it works), G9 (cheap correction), G10 (scope down when unsure), G11 (say why), G15 (granular feedback), G17 (global controls) and G18 (announce changes).
   - The full mapping is in DESIGN_RULES.md §A. HAX is High* as guidance.
   - The HAX evidence base is a 2019 study with 49 practitioners rating 20 products. It was not an outcome study (C2), so whether it carries over to this product is judgment (L).

2. **Citations raise trust whether or not they are correct, so sources must be checkable at claim level** (C8, C9 — High). Checking a citation lowers trust (C8).
   - Product rule: each factual sentence in a draft links to a visible snippet from its source, with date and URL.
   - A claim with no source is marked "unverified" and cannot be sent until it is edited or acknowledged.
   - Never show a decorative "Sources (5)" badge.
   - This builds on AG-7 C23/C24.

3. **Do not show a numeric AI confidence score** (C6 + C9 — High; C4 guidance High*; C10 Med).
   - Users rarely spot a miscalibrated score unaided: 26–29% did without support, about 74–76% with support, but the support caused spillover distrust (C6, n=252). Overconfident scores raised misuse from about 28% to 41% (C6).
   - Displaying AI confidence, high or low, lowered trust and sharing (C9).
   - Microsoft's reliance research separately warns that any mitigation can backfire and must be tested (C12).
   - What works better:
     - categorical labels with a stated action per level (PAIR, C4);
     - first-person uncertainty in words: "I couldn't confirm their headcount" improved accuracy, n=404 (C10);
     - highlighting the spans the user is most likely to need to edit, rather than spans the model was unsure about (C11, n=30).

4. **Explanations increase acceptance of wrong suggestions too** (C7 — Med; AG-7 C24 likely includes the same study, so not independent). A "why this account" explanation is evidence for the user to check, not a persuasion device. Pair it with the sourced facts and an obvious "this is wrong" control (HAX G9 and G15).

5. **Review quality decays over time, and the product must measure that** (C13 — Med that the decay exists, one workshop paper; C14 model and C15 anecdote — Med/L on the remedies).
   - In 11,429 reviews of AI-agent code, approval rose 30.1% → 36.8% and inline comments fell 22% over 7 months, while review latency rose about 3.5×. Human-written code did not show the same shift (C13).
   - Modelling suggests that escalating everything can make a system less safe (C14).
   - Product rules:
     - show each user their acceptance rate, edit rate and time per review;
     - show the oldest queued item's age and cap the size of the daily queue;
     - keep rejected drafts visible;
     - gate only irreversible actions (sending, booking) item by item (C15).

6. **Small-number rates: denominator first, range second, verdict last** (C16–C19; thresholds are L).
   - Show "3 of 40 replied" rather than "7.5%". Natural frequencies are understood better than percentages: SMD 0.69 in a meta-analysis (C18).
   - Show uncertainty by default. Authors usually leave it out (C17), and viewers fall back on simple shortcuts (C16).
   - Use a three-state verdict, as Optimizely does: winning / inconclusive / losing, plus "about N more sends needed" (C19).
   - Below a minimum count (my judgment: under 20 sends or under 5 events), show "Too early to tell" instead of a percentage.

7. **Dashboards: single screen, context for every number, colour used sparingly** (C20; Few is an expert source).
   - Follow overview → flagged items → detail → action.
   - Give every KPI a comparison: target, previous period or baseline.
   - Reserve colour for the one or two things that need attention.

8. **Accessibility target: WCAG 2.2 AA in full** (C21, C22 — High*).
   - The criteria that matter most for dense dashboards are:
     - 2.4.11 Focus Not Obscured: sticky headers and footers must not cover the focused row;
     - 2.5.8 target size of 24×24 px or equivalent spacing, which matters for dense table icons;
     - 2.5.7 a single-pointer alternative to drag, for pipeline boards;
     - 1.4.11 3:1 non-text contrast, including chart lines and focus rings;
     - 1.4.1 colour is never the only signal;
     - 3.3.7 Redundant Entry;
     - 3.3.8 Accessible Authentication.
   - Chart elements are exempt from 1.4.11 only if the same values appear as visible labels or in a table (C22).
   - EAA legal exposure is probably low: it covers consumer-facing services, not B2B, and service microenterprises are exempt; mixed internal/external systems can still be in scope (C23, Medium; needs a legal check). The bar should still be 2.2 AA, because the brief names users with accessibility needs. Treat this as High* on standard and L on legal scope.

9. **Multi-role IA** (C31 — Medium; mostly practitioner-level and L).
   - Use a small fixed role set: Owner, Admin, Member (can approve), Viewer (read-only), Guest (agency client or single-workspace).
   - Roles are scoped per workspace, and "highest permission wins" (Notion model).
   - Delegate through team or workspace owners rather than custom roles, as Linear does.
   - Route approvals by reversibility and blast radius (C15).
   - There is little peer-reviewed research here, so the evidence is weak.

10. **Notifications: a daily digest by default, real-time only for time-critical events** (C29, C30 — Medium).
    - Batching 3× a day improved attention, mood, productivity and stress against a control in a 2-week randomised field study (n>200). Hourly batching gave little benefit, and turning alerts off raised anxiety (C29).
    - Email batching did not reduce stress (C30).
    - Real-time triggers: positive reply, meeting booked or rescheduled, a meeting within 2 hours with its prep pack. Everything else goes in the digest at the user's chosen time(s).

11. **Component library: shadcn/ui (Base UI default) + Recharts v3 via shadcn charts + TanStack Table** (C24–C28 — High on facts; L on the choice). Full comparison is in DESIGN_RULES.md §G.
    - shadcn made Base UI its default in July 2026. Radix is still supported. shadcn ships an agent skill for migration, which fits Claude Code.
    - Everything is MIT-licensed and the code is owned in-repo.
    - Mantine 9 (MIT, active) is the batteries-included fallback.
    - Chakra 3 is fine, but its default density is lower.
    - Headless UI has a small component set and a slower release cadence.
    - Avoid the `@tremor/react` package: last npm release 13 Jan 2025.

## Claims table
| C# | Claim | Source | Date | Tier | n | Stated/Inferred | Conf |
|---|---|---|---|---|---|---|---|
| C1 | HAX has 18 guidelines across 4 phases: initially (G1–2), during interaction (G3–6), when wrong (G7–11), over time (G12–18) | S1, S3 | 2019-02-01 / live | T1 | n/a | Stated | High* |
| C2 | HAX was derived from 150+ recommendations and validated by 49 design practitioners against 20 AI products; CHI 2019 | S2, S1 | 2019-05 | T1 | 49 practitioners, 20 products | Stated | High* |
| C3 | PAIR chapters: User Needs, Mental Models, Explainability+Trust, Data Collection, Feedback+Control, Errors+Graceful Failure; GenAI update announced Nov 2023 | S5 | 2023-11-22 | T1 | n/a | Stated | High* |
| C4 | PAIR: test whether confidence displays help, and skip them if they mislead. Prefer categorical levels with a defined action per level; numeric % is risky; offer N-best alternatives when confidence is low; give partial explanations with progressive disclosure | S4 | undated (v2 era) | T1 | n/a | Stated | High* |
| C5 | PAIR: be open when missing data lowers quality; add explanation detail as stakes rise; give a recovery path and a way to teach the system | S4 | undated | T1 | n/a | Stated | High* |
| C6 | Miscalibrated confidence: overconfident AI raised misuse (28.2%→41.3%); underconfident raised disuse; 26–29% detected miscalibration without support, ~74–76% with support; the support caused spillover distrust | S6 | 2024 (arXiv v4) | T1 | 252 (2 exps) | Stated | High with C9 for "confidence numbers are risky"; Med for the specific figures |
| C7 | Explanations did not improve human+AI team accuracy; they raised acceptance of AI recommendations whether right or wrong | S7 | 2021 (CHI) | T1 | 3 datasets, n not in abstract | Stated | Med (AG-7 C24 review likely includes this study; not independent) |
| C8 | Trust rose with citations even when they were random; trust fell when users checked them | S8 | 2025 (AAAI) | T1 | n not in abstract | Stated | High (with C9) |
| C9 | Reference links raised trust in GenAI search even when hallucinated; displaying AI confidence (high or low) lowered trust and sharing | S9 | 2025-04 (preprint) | T1 | US-representative RCT + 12k-query audit | Stated | High (with C8) |
| C10 | First-person uncertainty wording ("I'm not sure") reduced agreement with wrong answers and raised accuracy; general-perspective wording was weaker and not significant | S10 | 2024 (FAccT) | T1 | 404 | Stated | Med (single study; C11 and C4 test different things) |
| C11 | Highlighting tokens likely to be edited sped up tasks and targeted edits; highlighting by generation probability gave no benefit | S11 | 2023–24 (ACM) | T1 | 30 programmers | Stated | Med |
| C12 | Microsoft research: overreliance mitigations can backfire, so test them in user research before shipping (says nothing on confidence displays) | S12 | 2025 (MSR-TR-2025-4) | T1 | synthesis of multiple studies | Stated | Med |
| C13 | Reviewers of AI-agent code approved more over time (30.1%→36.8%), with 22% fewer inline comments; not explained by PR size; review latency rose ~3.5×; human-authored PRs did not show the same shift | S13 | 2026-06-21 | T1 (KDD 2026 SE 3.0 workshop) | 400 reviewers, 11,429 reviews, 7 months | Stated | Med (single paper) |
| C14 | Modelled: with a fatiguing reviewer, safety is inverted-U in escalation rate, so full escalation is not optimal | S14 | 2026-06-08 | T1 (preprint, model) | 125 labelled actions + model | Stated | Med |
| C15 | Practitioner: always-ask approval trains reflexive approval. Use queues with batched review, keep rejects, and show rejection rate and oldest-item age; gate irreversible actions individually | S15 | 2026-08-27 | T3 | anecdote | Stated | Med (T3 anecdote) |
| C16 | Users rely on simple shortcuts (visual distance) and ignore uncertainty; adding mean markers biased decisions; quantile dotplots gave the least biased effect-size estimates | S16 | 2020 (TVCG) | T1 | MTurk, n not retrieved | Stated | Med |
| C17 | Visualisation authors value uncertainty but usually omit it | S17 | 2019 (VIS) | T1 | 90 surveyed + 13 interviewed | Stated | Med |
| C18 | Natural frequencies were understood better than percentages (SMD 0.69) | S18 | 2011 (Cochrane) | T1 | 7 comparisons, 642 participants | Stated | Med (single meta-analysis; health context) |
| C19 | Optimizely labels results winning / inconclusive / losing by whether the CI crosses 0, and shows "visitors remaining" when data is insufficient | S19 | updated 2026-10-23 | T2 | product docs | Stated | Med |
| C20 | Few: dashboards fail on single screen, context, decoration and colour; support overview → attention → detail → action | S20 | 2007 | T3 (expert) | n/a | Stated | Med |
| C21 | WCAG 2.2 new AA criteria: 2.4.11, 2.5.7, 2.5.8 (24×24), 3.3.8; new A criteria: 3.2.6, 3.3.7; 4.1.1 removed; Recommendation 5 Oct 2023 | S21 | 2023-10-05 | T1 | n/a | Stated | High* |
| C22 | 1.4.11: graphics needed for understanding require 3:1; exempt if visible labels carry the same information; disabled controls exempt; 2.999:1 fails | S22 | live | T1 | n/a | Stated | High* |
| C23 | EAA enforced 28 Jun 2025; excludes B2B and employee-facing systems (mixed internal/external systems can be in scope); service microenterprises (<10 staff and/or ≤€2M) exempt; EN 301 549 references WCAG 2.1 AA | S23 | 2025 | T2 (vendor) | n/a | Stated | Med |
| C24 | shadcn/ui made Base UI its default in July 2026; Radix not deprecated; init with `-b radix`; agent skill migrates component by component | S24 | 2026-07 | T2 | n/a | Stated | High* (vendor changelog) |
| C25 | shadcn charts use Recharts v3; `accessibilityLayer` adds keyboard and screen-reader support | S25 | live | T2 | n/a | Stated | High* for Recharts v3; Med for the accessibility claim (C28 contradicts) |
| C26 | npm (accessed 2026-12-01): @base-ui/react 1.9.0 (2026-10-09, MIT); radix-ui 1.8.1 (2026-10-12, MIT); shadcn CLI 4.23.1 (2026-11-25); @mantine/core 9.8.3 (2026-11-28, MIT); @chakra-ui/react 3.38.0 (2026-11-03, MIT); @headlessui/react 2.2.10 (2026-04-07, MIT); recharts 3.11.3 (2026-11-29, MIT); @tanstack/react-table 9.3.1 (2026-10-12, MIT); @tremor/react 3.18.7 (2025-01-13, Apache-2.0) | S26 | 2026-12-01 | T1 (registry data) | registry | Stated | High* (authoritative registry) |
| C27 | Tremor's focus moved to copy-paste "Tremor Raw" (Radix + Tailwind); Tremor joined Vercel | S27 | 2025 | T2 | n/a | Stated | Med (with C26) |
| C28 | Recharts accessibility gaps (2024): arrow-key navigation is opt-in; vertical and funnel charts lacked keyboard support; behaviour inconsistent | S28 | 2024-05 | T3 | maintainer thread | Stated | Med (may be fixed in v3) |
| C29 | Batching notifications 3×/day improved attention, productivity, mood and stress against control; hourly gave few benefits; no-alerts increased anxiety | S29 | 2019 (CHB) | T1 | >200, 2 weeks, India | Stated | Med |
| C30 | Email batching was linked to higher self-rated productivity only with longer email time; no stress reduction | S30 | 2016 (CHI) | T1 | 40 workers, 12 days | Stated | Med (counter-evidence to C29) |
| C31 | Slack, Notion and Linear: small fixed role sets incl. Guest; Notion "highest permission wins"; Linear delegates via team owners with no custom roles; inherit defaults per org | S31 | 2026-04-09 | T2/T3 | 3 products | Stated | Med |
| C32 | GOV.UK practice: plain language and short chunks help all readers. User research found even skilled readers missed the "not" in contractions like "can't" | S32 | 2016-02-23 | T3 | anecdotal/user research | Stated | Low–Med |
| C33 | Interval for small-n proportions: Wilson or Agresti-Coull over the Wald (normal) interval | S34 (abstract not retrieved) | 2001 | T1 | n/a | Inferred (from known literature) | L |

## Exploration
- **Rubber-stamping is measurable and it drifts upward** (C13). A review-first product's real failure mode is not bad drafts. It is a founder who stops reading them by week 3.
  - Build in a "review health" panel: per-user accept-as-is rate, median seconds per review, edit rate.
  - Nudge when someone accepts as-is more than 90% of the time with a falling time per review (threshold is L).
- **Make sources easy to check** (C8 vs AG-7 C23). Checking lowers trust, and harder corrections raised wrong acceptances. Inline snippet preview on hover/focus turns checking into a one-keystroke action. The trust that survives a check is the calibrated kind.
- **Highlight by edit-likelihood** (C11). Highlight the parts the founder most often edits: personalised facts, numbers, names, claims about the prospect. Learned edit patterns (the "learns from every outcome" loop) can drive the highlight. Model token probability should not.
- **First-person agent voice for gaps** (C10). Research notes say "I couldn't find X," not "Data unavailable."

## Surprises
- Random or hallucinated citations still raise trust (C8, C9).
- Displaying AI confidence lowered trust even when confidence was high (C9).
- Turning notifications off raised anxiety (C29). An "off" switch is not the humane default; a digest is.
- shadcn/ui switched its default from Radix to Base UI in July 2026 (C24).
- The Tremor npm package has had no release since Jan 2025 (C26).
- The EAA does not apply to B2B tools, per Deque (C23).

## What would change our strategy
- If the acceptance rate in our own pilot stays flat and edits stay high over 4+ weeks, the habituation guardrails (C13) can be lighter.
- If user testing shows categorical evidence labels drive blind acceptance, drop them too (C4, C12).
- If a legal review says the EAA or UK law applies to the product, accessibility becomes a release blocker, not a target.
- If Base UI shows accessibility regressions against Radix, use `-b radix` (C24).

## Unanswered / weak
- The NN/g explainable-AI article was rate-limited and not read.
- PAIR's named pattern list (v2 site) was not retrievable as text; only the chapter PDF was read.
- No peer-reviewed research was found on workspace switching or permission-UI usability. Section E rules are practitioner-level or L.
- No empirical threshold exists for when to suppress a rate as "too early." The thresholds are L.
- The Brown/Cai/DasGupta abstract was bot-blocked. Wilson is L.
- UK legal obligations for private B2B (Equality Act 2010) were not researched.
- Recharts v3 accessibility defaults were not confirmed (C28 is from 2024).
- Fitz et al. (C29) was done in India with smartphone notifications; transfer to a B2B web app is L.
