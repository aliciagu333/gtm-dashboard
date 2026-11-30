# AG-3 Writing & persona: Independent audit
> Auditor: independent agent that did not see the research reasoning · Audited: 2026-11-30 · Inputs: BRIEF.md, FINDINGS.md, SOURCES.md
> Method: re-opened the cited sources for 21 of 26 claims (WebFetch/WebSearch). The LinkedIn help page (S12) blocks fetching, so C14 was checked through a secondary copy of the User Agreement text. S8 failed to load, so C9 was checked through third-party citations. S6 (Woodpecker) was not opened.

## Verdict: PASS WITH FIXES

Most numbers match their sources, and the main framing holds up: vendor data is treated as priors, and the reply-rate averages are not comparable with each other. But the audit found:
- **3 misreadings of sources:** C11, C13, C19.
- **1 confidence rating that breaks STANDARDS:** C15 and C16 come from the same authors, so they are not independent.
- **1 conclusion that its own source contradicts:** Conclusion 6 says "non-pitch", but the winning note in S11 was an openly stated sales message.
- **Several conclusions that add advice no claim supports:** Conclusions 2, 4 and 5.
- **Brief question 6 is not answered at all.** That is learning a founder's voice from sent mail safely. The Exploration section of the brief is also missing.

The findings are not "done" under the brief until fixes 1–12 are made.

## Claim checks
| C# | Verdict | Note |
|---|---|---|
| C1 | Confirmed (fix n) | S1 says the best emails are "between 50 and 100 words". It also says replies "drop sharply once emails exceed 100 words". Dated 2026-01-29. n is stated, not missing: "1M+ executive sales cycles". The text gives no reply rates for each word band. Med is right (one vendor). Hunter disagrees (see counter-evidence). |
| C2 | Confirmed (fix n) | Gong: 1–4 words best for opens. Saleshandy: 5–7 words. The Gong page gives both 28M+ and "25 million" for its sample. The Saleshandy sentence leaves out the number. Hunter recommends a third length, 5–6 words. The conflict is real, so L on exact length is right. |
| C3 | Confirmed | S2 has the heading "Buzzwords & numbers reduce open rates by up to 17.9%" and says social proof works "in the body… not in the subject line". Dated 2025-07-24. The sample is 28M+ or 25M (the page is inconsistent). |
| C4 | Corrected | The company-based 3x lift for directors+ and the individual-based 2x+ lift for non-managers (+50% for directors+) are right. n = 30k+ emails from 250+ companies, dated 2023. **But the activity-based "3X" is not broken out by seniority.** So Conclusion 3's "works for both" is not supported. Also, for lower-level buyers company mentions showed "little correlation". The sample is small and old for a rule. |
| C5 | Confirmed (caveat) | Saleshandy: under 200 prospects, 15–20%; 500–1,000 prospects, 8%. Woodpecker was not checked. Reliability flag: the stated data window is "July to October 2026", but the page shows "Updated: Oct 7, 2026". It also gives two different counts of sending accounts (2,906 vs ~39,800). |
| C6 | Confirmed (fix date) | S5 calls the Interest CTA "the highest performing call to action". The page shows no numbers for it, and "sell the conversation" is the author's reasoning, not a measured result. Date is 2021-10-20, not n.d. Med is generous; Low–Med fits better. |
| C7 | Confirmed (downgrade) | "78% more positive replies than emails with hard CTAs" and "multiple CTAs performed worst" are both in S3. H depends on C6, which has no numbers and dates from 2021. The 2026 Saleshandy data-date problem (see C5) also applies. Recommend Med. |
| C8 | Corrected | 58.6% of replies come from steps 2–6: confirmed. 3–5 steps: confirmed. n = 7,530,489. **"Step 3 books more than steps 1+2" contradicts the page's own numbers.** Steps 1+2 book 46.4% of meetings and step 3 books 35.6%. Drop that part or mark it as contested. |
| C9 | Unsupported as cited | S8 (`?frame=0`) is not an archive. It is a URL variant of S7 and failed to load. Third-party copies say the "2025 study" used **16.5M emails from 2024**, so n is not "not stated". 8.4% is a per-step reply rate measured on a different denominator from the 2026 edition (S22 itself notes the stricter denominator). Secondary sites disagree on whether the tripling happens at the 4th or 5th email, and one does not clearly credit it to Belkins. Mark Low until the primary is found (e.g., on the Wayback Machine). |
| C10 | Confirmed (caveat) | S7 does say switch to LinkedIn "rather than extending the sequence". But the LinkedIn "7%+" is campaign data from Expandi with no stated denominator. It probably counts accepted connections, so it cannot be compared with the email per-step rate (0.59%). Expandi sells LinkedIn automation, which conflicts with Conclusion 6's "by hand" rule. |
| C11 | Corrected | S9 says the phrase **"increases reply rates, BUT… decreases meetings booked by 14%"**. "Did 14% worse" misstates which metric dropped. n = 304,174 follow-up emails, not "not stated". Dated 2021. Nothing in the source covers "following up". |
| C12 | Corrected | 26.42% vs 26.37% acceptance: confirmed. Replies are 9.36% vs 5.44%, which is +72%; "nearly double" overstates that. This is a Belkins study run through Expandi, and the 20M+ figure is platform-wide, not this comparison. H (with C13) is acceptable on acceptance but not on reply lift. |
| C13 | Corrected (misread) | Acceptance: no note 31%, honest note 29%, vague note 32%. Qualified calls: +76% (6.62% vs 3.77%) for the **"Honest sales message"**, described as "transparent, direct… clear CTA". That winner *was* the pitch. "Pitching cuts acceptance" rests on a 2-point gap with no significance test. n ≈ 9,000 marketing leaders at large companies. Test date was about Dec 2025. |
| C14 | Confirmed (secondary) | The User Agreement text bans "bots or other unauthorized automated methods" used to "add or download contacts, send or redirect messages". The primary page is blocked for fetching. Confirm the §8.2 number and the scraping clause directly. One T1 source is fine for a legal rule. |
| C15 | Confirmed (downgrade) | Fast Company article (2026-04-25) by Molnar himself. 1,300+ US adults. Disclosed AI drew "lazy" and "insincere"; undisclosed authorship was rated as positively as human. **Same authors as C16, and probably the published version of that preprint, so the two are not independent. H fails STANDARDS. Use Med.** The messages were personal (e.g., apologies), not B2B. |
| C16 | Confirmed (fix tier) | Zhu & Molnar preprint, n = 647, pre-registered. Undisclosed messages were "virtually indistinguishable" from human ones. It is an un-peer-reviewed arXiv preprint, so call it T1-preprint at most. Hypothetical personal and professional scenarios, not cold sales email. Should be Med, not H. |
| C17 | Confirmed | Coman & Cardon, n = 1,100 professionals. Sincerity of supervisors dropped from 83% to 40–52% with high AI use. Scope is supervisor-to-employee routine messages, so its relevance to cold outbound is indirect. Med is right. |
| C18 | Confirmed | 23 effect sizes; r = 0.26 (agreeableness, neuroticism) to 0.30 (openness). 2021. H is acceptable together with C19. |
| C19 | Corrected | n = 85,724 is right. **The .18–.39 range is for observer-reported traits. Correlations with self-reported traits were only about .08–.14.** This *strengthens* Conclusion 8, but the claim as written is wrong. 2022, Psychological Bulletin. |
| C20 | Confirmed | Gmail: "below 0.1%" and never "0.3% or higher". Thresholds apply to any message type. |
| C21 | Corrected (minor) | One-click unsubscribe is required above 5,000/day for "marketing messages and subscribed messages", not marketing only. 48h is in the FAQ (S18) as a recommendation that is enforced. S19 does not mention 48h. These rules apply to Gmail recipients only. Laws (CAN-SPAM, GDPR/PECR) are not covered. |
| C22 | Confirmed | Instantly: 3.43% average, top tier 10.7%+, data Jan–Dec 2025. Replies are all replies divided by sent, and may include auto-replies. Instantly sells AI tools (vendor bias). |
| C23 | Confirmed | Hunter: 4.5% sequence reply rate, 31M emails from 2025. "Reply" is undefined. |
| C24 | Confirmed | Belkins: 0.45% (unique replies ÷ sent). H1 0.50% vs H2 0.40%. n = 7,530,489. |
| C25 | Confirmed | S1 says "30.2% less likely to reply". This is relative, not a rate. Same n note as C1. |
| C26 | Confirmed as judgment | Labeled L/inferred, which is honest. Brief question 4 is still effectively unanswered (see below). |

## Conclusion checks
1. **Rule 1 (50–100 words): partly overreached.** It is one vendor at Med and is stated as a hard rule. Hunter finds high replies at 61–80 *and* 181–200 words. Instantly only says top senders use under 80 words, and that is observational. Present it as a default prior.
2. **Rule 2 (subjects): overreached.** No claim supports "in the prospect's own words" or "no selling". "Short" is contested (1–4 vs 5–7 vs 5–6 words). "Opens are unreliable" has no cited claim, even though C2 and C3 are themselves open-rate findings. The conclusion tells readers to judge subjects by replies while relying on open-based evidence.
3. **Rule 3 (seniority): mostly supported.** But "recent-activity hooks work for both" is not in S4, and the evidence is 30k emails from 2023. "Small lists outperform" is confounded, as C5 already admits.
4. **Rule 4 (one soft CTA): supported.** But "for executives, offer something of value (benchmark, insight)" has no claim behind it. Either cite it or label it as judgment.
5. **Rule 5 (sequence): overreached.**
   - "Complaints rise with long sequences" rests only on C9, which could not be verified.
   - "Never write 'following up'" has no evidence.
   - "Never heard back" *raises* replies and lowers meetings (C11).
   - C8's step-3 claim contradicts the source's own numbers.
6. **Rule 6 (LinkedIn note): contradicted on "non-pitch".** The best note in S11 was an openly stated, transparent sales message with a clear CTA. The reply lift is +72%, not double. The manual-only rule (C14) holds.
7. **Rule 7 (AI copy): evidence overstated, and the rule needs nuance.** The disclosure studies are one research team, with personal messages and hypothetical scenarios. Decision-maker surveys point the other way: Hunter reports 69% are bothered if AI wrote the email. The Surprises section says hiding AI matters less, while the rule says "indistinguishable", so the two pull in different directions. Founder review stays well grounded.
8. **Rule 8 (tone): half supported.** C18 and C19 support *not* guessing personality. But no claim shows that role, seniority, stage, channel or public writing predict tone preference. That half is judgment (L) and should be labeled so.
9. **Rule 9 (deliverability): supported.** Add that one-click unsubscribe also covers "subscribed" messages, that these are Gmail rules, and that the legal floor (CAN-SPAM, GDPR/PECR for EU prospects) is a separate requirement.
10. **Rule 10 (own positive-reply metric): supported.** 0.45%–4.5% is about 10x, and the definitions differ.

## Unanswered or weakly answered brief questions
- **Q1:** Send *timing* (day and time) is not covered. Personalization depth is covered only by vendor data. No controlled or academic study is cited.
- **Q2:** LinkedIn note *length*, DM follow-up count and DM copy are not covered. All LinkedIn data comes from automation vendors (Expandi, LaGrowthMachine).
- **Q3:** Weak. No evidence is given that role, industry, stage or public writing predict *preferred tone*. Privacy and protected traits are mentioned only as "never personality guesses". Nothing covers GDPR or special-category data, or the legality of inferring traits from public writing.
- **Q4:** Not answered. C26 is judgment only. There is no inventory of tones and no evidence on when each wins.
- **Q5:** Partly answered. Nothing covers whether **spam filters** penalize AI or templated text. "What makes copy read as human" is not answered.
- **Q6: Not answered at all.** No claims cover read-only access scopes (e.g., Gmail `gmail.readonly` and Google's restricted-scope verification), what to extract, what never to store, retention, or PII redaction. The voice-profile deliverable is not mentioned.
- **Exploration (~20%):** The section is missing.
- **Counter-evidence asked for in the brief:** "Personalization did NOT help" and "AI copy performs equally" were not searched for (see below). The confound between copy and deliverability is noted only for C5.

## Missed counter-evidence
1. **Hunter, State of Cold Email 2026** (already cited as S21): https://hunter.io/the-state-of-cold-email
   - Longer emails can do well too: high reply rates at 61–80 *and* 181–200 words. This goes against "replies drop sharply past 100".
   - 69% of US decision makers say AI-written email bothers them unless it feels human. This is in tension with C15/C16's "no skepticism".
   - Manually edited emails reply at 5.2% vs 4.4% for fully automated ones. This supports founder review.
2. **Heiding, Lermen, Kao, Schneier, Vishwanath (2024), arXiv 2412.00586:** https://arxiv.org/abs/2412.00586
   - Fully AI-automated spear-phishing emails got a 54% click-through, the same as human experts' 54%. AI with a human in the loop got 56%; the control got 12%. n = 101.
   - This is direct evidence that AI-personalized email can perform *as well as* expert human copy. The domain (phishing) and the small n limit how far it applies.
3. **Sahni, Wheeler & Chintagunta, Marketing Science (2018), randomized field experiments:** https://pubsonline.informs.org/doi/epdf/10.1287/mksc.2017.1066 (working paper: https://gsb.stanford.edu/faculty-research/working-papers/personalization-email-marketing-role-non-informative-advertising)
   - Adding just the recipient's name to the subject line raised opens by about 20% and leads by about 31%, and cut unsubscribes by about 17%.
   - This is T1 evidence that *shallow*, non-informative personalization works. Rule 3 implies only relevance-based personalization matters, and this complicates that. It is also relevant to Rule 2 (subjects).

## Required fixes
1. **C11:** Restate as "'never heard back' raises replies but cuts meetings booked 14%". Set n = 304,174 and the date to 2021. In Rule 5, remove "following up" or label it as judgment.
2. **C13 and Rule 6:** Replace "non-pitch" with "honest, transparent note stating why you're connecting, with a clear CTA". Drop "pitching cuts acceptance" or say it is a 2-point gap with no significance test. Add n ≈ 9,000 and the audience (marketing leaders at large companies).
3. **C12:** Change "nearly double" to +72% (9.36% vs 5.44%). Note that this is joint Belkins/Expandi data and that the n for the comparison is unclear.
4. **C19:** State that .18–.39 is for observer-reported traits and that self-reported traits are only about .08–.14.
5. **C15 and C16:** Mark them as the same research team and not independent. Downgrade both to Med. Add the scope limit: personal and hypothetical messages, not B2B. Mark C16 as a preprint.
6. **C9:** Find the real 2025 primary (e.g., via the Wayback Machine) or downgrade to Low. Fix n (16.5M, 2024 data). Note the definition change (8.4% is per-step, on a different denominator). Rewrite the Surprise "Belkins reversed its headline" as partly an artifact of the definition change.
7. **C8:** Remove or flag "step 3 books more than steps 1+2". The source's own numbers contradict it (46.4% vs 35.6%).
8. **C4 and Rule 3:** Remove "recent-activity hooks work for both". Note that n is 30k emails from 2023.
9. **Rules 2, 4 and 8:** Cite or label as judgment (L) these parts: "prospect's own words", "no selling", "opens unreliable", "offer executives a benchmark/insight", and "observable facts predict tone".
10. **Metadata fixes:**
    - C1/C25: n = 1M+ executive sales cycles.
    - C6: dated 2021-10.
    - C7: downgrade to Med.
    - C5/C7: flag the Saleshandy data-window inconsistency.
    - C21: one-click unsubscribe also covers subscribed mail.
    - C10: Expandi data comes from an automation vendor, and the LinkedIn and email rates are not comparable.
11. **Add the missed counter-evidence** (Hunter length and AI-aversion data, Heiding et al., Sahni et al.). Soften Rules 1 and 7 to match.
12. **Answer Q6:** read-only OAuth scope, what features to extract, what never to store, retention and redaction rules. Also cover:
    - Q4: tone evidence, or an explicit "no evidence" with an experiment plan.
    - Q5: spam filters and AI text.
    - Q1: timing.
    - Q2: note length and DM follow-ups.
    - The Exploration section.
    - A legal-floor line (CAN-SPAM, GDPR/PECR).
