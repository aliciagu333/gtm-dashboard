# AG-16 Glance-first design + LinkedIn automation — Findings
> Serves: R2, R29, R30, R33 · Run: 2026-12-01 · Orchestrator research (8 searches) for M35 · Labels: High* = rule-setting authority / author's own work; L = judgment
> **Build spec (D100, D102):** the buildable version of this research is docs/spec/LINKEDIN_HELPER.md. Where they differ, the spec wins.


## A. "Too text-heavy" — evidence
| C# | Claim | Source | Tier | Conf |
|---|---|---|---|---|
| A1 | 79% of test users always scanned a new page; 16% read word by word | Nielsen 1997 "How users read on the web" (S1) | T1 | High* (replicated by NN/g since) |
| A2 | Concise text (≈half the words) scored 58% better usability, scannable layout 47%, combined 124% | Nielsen/Morkes 1997 (S1) | T1 | Med (one 1997 study, web content) |
| A3 | Progressive disclosure: show only the few most important options first, defer the rest to a secondary screen; what appears first signals importance | NN/g, Nielsen 2006 (S2) | T1 | High* |
| A4 | "Overview first, zoom and filter, then details on demand" | Shneiderman 1996, IEEE VL (S3) | T1 | High* (seminal) |
| A5 | A dashboard is the most important information, on a single screen, monitored at a glance | Few 2004/2006 (S4) | T3 expert | High* |
| A6 | Working memory holds about 3–5 chunks (≈4) | Cowan 2001 BBS (S5) | T1 | High |
| A7 | (prior) ~29% of employees use BI dashboards; digest-first lessons | AG-15 C24 | T3 | Low |
Conclusion: Alicia's concern is supported. Our wireframes put 5–8 dense boxes of sentences on most screens; that breaks A1–A6.

## B. LinkedIn sending by a browser agent — evidence
| C# | Claim | Source | Tier | Conf |
|---|---|---|---|---|
| B1 | LinkedIn does not permit third-party software, bots, plug-ins or extensions that automate activity on its site; users risk restriction or shutdown | LinkedIn Help "Prohibited software and extensions" (S6) | T1 | High* |
| B2 | User Agreement §8.2 bans bots or other unauthorized automated methods to send or redirect messages | User Agreement, effective 2025-11-03 (S7, via provision record) | T1 | High* |
| B3 | LinkedIn scans browsers for thousands of extension IDs (class actions filed Apr 2026) | Bloomberg Law 2026-04-07; PPC Land (S8) | T2 | High (two outlets) |
| B4 | LinkedIn sued scraping/automation firms in 2025 (Proxycurl shut down; ProAPIs) | Bloomberg Law 2025-12-18 (S9) | T2 | High* for scraping; not messaging |
| B5 | An AI-agent "cofounder" active on LinkedIn was banned | Nieman Lab 2026-03-26 (S10) | T3 | Low (single anecdote) |
| B6 | Vendor claims: 23% restriction rate in 90 days for automation users; Apollo/Seamless banned 2025 | cleverly.co 2026-05 (S11) | T4 | Low (vendor, unverified) |
| B7 | Official LinkedIn APIs cover sign-in and posting; messaging endpoints are restricted to approved partners | DesignRush 2026 (S12) | T3 | Med |
Conclusion: sending LinkedIn messages through a browser agent breaks LinkedIn's rules for every user who turns it on; enforcement is active. Decision is Alicia's (D82 pending).

## Sources
S1 https://www.nngroup.com/articles/how-users-read-on-the-web/ (alertbox 9710a) · S2 https://www.nngroup.com/articles/progressive-disclosure/ · S3 https://www.cs.umd.edu/~ben/papers/Shneiderman1996eyes.pdf (DOI 10.1109/VL.1996.545307) · S4 Few, Information Dashboard Design (2006); "Dashboard Confusion" (2004) · S5 Cowan 2001, doi:10.1017/s0140525x01003922 · S6 https://www.linkedin.com/help/linkedin/answer/a1341387 · S7 https://www.linkedin.com/legal/user-agreement §8.2 · S8 https://news.bloomberglaw.com/litigation/linkedin-hit-with-two-suits-over-browser-extension-tracking · S9 https://news.bloomberglaw.com/artificial-intelligence/linkedins-war-against-bot-scrapers-ramps-up-as-ai-gets-smarter · S10 https://www.niemanlab.org/reading/my-ai-agent-cofounder-conquered-linkedin-then-it-got-banned/ · S11 https://cleverly.co/blog/why-linkedin-automation-tools-get-your-account-banned-and-what-to-do-instead · S12 https://news.designrush.com/linkedin-ai-agents-official-api-mcp
Not independently audited yet (short orchestrator pass); audit before P4c.
