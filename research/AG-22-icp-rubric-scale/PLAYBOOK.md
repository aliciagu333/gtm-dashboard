# ICP rubric and account-bank playbook (AG-22)
> Serves: R1, R2, R28, R35 · Claim IDs → AG-22 FINDINGS · L = judgment

## 1. Rubric design principles
1. **Every criterion is a dated, sourced fact the founder can open** — never a model score. People adopt algorithms they can inspect and adjust [C4]; sellers need explanations to trust AI [C5]; explained ranking was associated with lift [C6].
2. **The founder can override any criterion** (met / not met, with a note). Small control raises adoption [C4]. Overrides are logged and used for learning.
3. **Three states per criterion:** met (source + date), not met (checked, with evidence), unknown (not checked, or past its freshness limit). Only "met" counts toward N; unknown is never a pass or a fail. (L)
4. **Disqualifiers are gates outside the 10**: a disqualified account is parked, it does not lose points. Matches top performers dropping non-ICP deals early [C2]. (L)
5. **Cover fit, pain, timing, reachability, ability to buy and value** — fit alone is mostly out of market [C7]; most buying groups already favour a vendor [C8].
6. **Only public dated facts; no third-party intent scores** [C9]. Weighting comes from the founder's own outcomes, not AI confidence [C3].

## 2. Generic 10-criterion template
| # | Criterion | Verified when | Source types | Freshness (L) | Why it predicts buying |
|---|---|---|---|---|---|
| 1 | Segment / use-case match | Company does X the product serves | Site, docs, product pages, app listing | 12 mo | No use case, no need (L) |
| 2 | Size / stage band | Headcount or funding stage in band | Registry, Form D, careers page, company website (no LinkedIn-derived data stored) | 6 mo | Small companies reply more (AG-2 C13); ability to adopt |
| 3 | Environment compatible | Required stack, region or regulatory fit | Docs, GitHub, job-post stack, status page | 6 mo | Integration cost blocks deals (L) |
| 4 | Pain evidence #1 | Public artefact shows the problem | Job post, GitHub issue, docs limitation, talk, forum | 90 days | Problem in their own words |
| 5 | Pain evidence #2 (independent) | Second source of a different type | As #4, different type | 90 days | Two sources cut false positives (L) |
| 6 | Trigger in window | Funding, owner hire, launch, regulation, former user joined (founder's own CRM, company team page or press only; no LinkedIn job-change feeds) | Form D, press, careers, changelog, news | 30 days (90 for regulation) | Only a minority are in market [C7]; champion moves (vendor) [C21] |
| 7 | No entrenched preferred vendor | No public use of a direct competitor, or visible switching | Integrations page, case studies, job posts naming tools | 6 mo | Preferred vendors win ~80% [C8] |
| 8 | Owner of the problem reachable | Named role owner + verified email or warm path | Team page, public posts on company site/blog/X (LinkedIn viewed by hand only, nothing stored), email verification at send | role 6 mo; email at send | Outreach must reach who decides (AG-2) |
| 9 | Ability to buy | Funded within 24 months, revenue evidence, or pays for adjacent tools | Form D, pricing page, filings, job budget hints | 12 mo | Budget gates every deal (L) |
| 10 | Strategic value | Deal size above floor, design-partner/logo fit, or reference into the segment | Founder-defined; pricing tier estimate | 12 mo | Durable value beats win rate [C1, C3] |

**Disqualifier gates (not counted):** already a customer or open deal; competitor; opted out / suppressed; shut down or acquired; recent large layoffs (L); outside legal/geographic scope; EU/UK contact without an LIA on file [C19]; no reachable person after research.

## 3. Changes by stage (L, built on AG-1; no stage-specific ICP evidence found)
| | Pre-seed | Seed | Series A+ |
|---|---|---|---|
| ICP status | Hypothesis per segment (AG-1: 3–7 segments) | Pattern from first deals (4 of 5 deals follow the same stages, AG-1) | Data-driven from closed-won and churn; ~30+ wins a rule of thumb (C22, Low) |
| Stress | 4–5 pain; 8 founder-to-founder reachability; 10 = learning / design-partner value | 6 trigger; 9 ability to buy; 7 incumbent | 10 = ACV/retention band; 8 = 2+ buying-group roles; churn-derived disqualifiers |
| Relax | 9 (willingness to pilot counts); 7 | 10 (logo value only) | 5 can be one strong source when 3 + 6 hold |
| Tie-break | Freshest pain evidence | Fresh trigger | Value band, then trigger |
| Learning | Which segments give commitments | Per-criterion meeting rate once n ≥ 30 | Per-criterion win and retention, with churn [C3] |

## 4. Display rules
- "**Meets 7 of 10 verified criteria**" (+ "2 unknown"). Never a %, probability or AI confidence.
- Each criterion a chip (met / not met / unknown); click → source URL, published date, checked date, ≤1-line paraphrase.
- A met criterion becomes "unknown (stale)" past its freshness limit; the count updates.
- Gates show as a banner ("Parked: competitor"), never a low score.
- Founder overrides labelled "founder" with the note.
- After 30+ outcomes, plain counts: "accounts meeting #6 booked 2 of 9 meetings" — raw counts, not a model.

## 5. Scale plan (tens of thousands of accounts)
**Layered funnel (L):**
- **Universe (10k–50k, cheap):** registries (Companies House [C12]; EDGAR Form D, AG-2), job boards (Greenhouse [C13]; check Lever, Ashby), GitHub orgs [C14], news/press, app stores, founder-imported lists.
- **Gates + criteria 1–3** on cheap fields.
- **Watch list (~500–2,000):** checked weekly for triggers.
- **Active queue (~2–4 weeks of sends):** full 10-criterion research + contact verification.

**Paid options (optional, prices as dated):** PDL Pro from $98/mo ~350 credits (~$0.28/credit, arithmetic) [C15]; Apollo Basic $49/seat/mo annual, 30k credits/yr (~$0.02/credit, third-party) [C16], API Custom only [C17]; Crunchbase API Enterprise-only, ~$20k/yr median [C18] — not a default.

**Cost per account:** (research calls × price per call) + (enrichment credits × price per credit) + verification cost — track per sent account against meetings produced.

**Refresh (L):** triggers and pain weekly for the watch list; firmographics quarterly; role re-check if >6 months (~1%/month change [C10]); email verified at send (7.5% invalid in 3 months [C11]).

**Dedupe (L):** primary key normalized registrable domain (follow redirects); secondary registry IDs (Companies House number, CIK); fuzzy name+location → human review, never auto-merge; contacts by email, then name + company.

**Accuracy checks (L):** weekly audit of 10–20 active accounts (does the source still say it?); link-rot and mismatch rates; bounce <2% (AG-2); a criterion with >10% mismatch is demoted until fixed.

**Compliance:** LIA record per campaign [C19]; source + date per data point; objection or opt-out → suppressed immediately, no override for direct marketing (Art. 21(2)–(3); EDPB v2 fn 102); delete the rest of the data but keep a minimal hashed suppression record; 48h is the outer limit, not the target [C19]; respect robots/terms; nothing behind a login; no LinkedIn-scraped datasets [C20], LinkedIn by hand (D83/D84); CAN-SPAM, CCPA, PECR per AG-2.

## 6. Prioritisation under the send cap
- **Capacity (L):** 30/day ÷ (~4 emails × ~1.5 contacts) ≈ 5 new accounts/day (~100–110/month); ~2/day during the ramp from 10.
- **Tiers:** A = gates pass, N ≥ 7, trigger (#6) within 30 days → sequence queued for Owner approval within 7 days (D84) · B = N ≥ 7, no trigger → spare capacity · C = N 5–6 → watch list · D = N < 5 → universe only.
- **Daily order:** Tier A by trigger age, then N, then newest pain; then B; plus a 10–20% exploration slice from new segments (pre-seed especially).
- **Before approval:** criteria past freshness drop to unknown and the account is re-tiered before the founder sees the sequence; email verified at send.
- **Weekly:** recount meetings per tier and criterion; change thresholds only when n ≥ 30 (AG-2).
- **Personas:** A, D use the free layer; E needs LIA records and #8 extended to the buying group; F needs dedupe across client banks; G, H rely on per-criterion sources.

## Audit fixes (AG-22 AUDIT, 2026-12-01)
- **Capacity assumptions:** ~21–22 send days/month; the 30/day cap applies **per mailbox** (each extra mailbox adds throughput and an equal number of Owner approvals). ~1,300 new accounts/year per mailbox at full ramp.
- **A 10/10 score is perishable** (criteria 4–6 expire in 30–90 days). The 10k–50k universe is an index that refills a 50–100-account 10/10 active queue, not a backlog of contactable 10/10 accounts.
- **EDGAR User-Agent email** is a required founder setting, never a repo default.
- **LinkedIn ban shown in the UI**, not only docs: scraper tools (Proxycurl alternatives) are blocked as data sources.
- **Per-campaign LIA** is a project choice (L); some regulators (e.g. CNIL) allow B2B job-related prospecting without consent if informed + easy objection.
