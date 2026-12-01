# AG-22 audit: ICP rubric and scale (fresh-eyes fact-check)
> Audited 2026-12-01 · 17 web calls · Verdict: **Pass with required fixes** (all applied 2026-12-01)

## Claim checks
| Claim | Status | Note |
|---|---|---|
| C12 Companies House 600/5 min | Verified | 429 for rest of window; repeat offenders can be banned |
| C13 Greenhouse GET unauthenticated | Verified | Rate limit unpublished |
| C14 GitHub 5,000/h token, 60/h without | Verified | Unauth limit per IP |
| EDGAR fair access | Verified | 10 req/s; User-Agent must declare company + admin email → founder setting |
| C15 PDL Pro $98/mo ~350 credits | Verified | Free tier hides email/phone/address |
| C16/C17 Apollo | Partly | Official page shows no prices; $49/$79 third-party only |
| C18 Crunchbase API Enterprise, $20k median | Verified | n=70, ~$4.4k–$51.6k |
| C19 EDPB LI v2 | Partly / wrong on objection | v2.0 adopted 10 Nov 2026; direct-marketing objections cannot be overridden (fn 102) |
| C10 Lusha decay | Verified, scope fix | US VP/C-suite sales leaders, backward-looking, floors |
| C20 Proxycurl | Strengthened | Shut down 4 Jul 2025 to comply with settlement |
| Capacity math | Verified with assumptions | 30 ÷ (4 × 1.5) = 5 accounts/day; ~1,300/year per mailbox |

## Scale, plainly
- ~1,300 new accounts/year per mailbox at full ramp: 10k takes ~7.7 years, 50k ~38 years.
- Active queue 50–100 and watch list 500–2,000 are consistent.
- "Tens of thousands of 10/10" is not achievable as a contactable bank: 10/10 is perishable (30–90-day criteria). Honest goal: a 10k–50k universe that refills a 50–100-account 10/10 queue.
- 5 Owner approvals/day per mailbox is manageable.

## Fixes applied
Objection = immediate suppression, no override, hashed suppression record; Lusha scope; Apollo pricing label; Proxycurl shutdown; LinkedIn leaks closed in criteria 2, 6, 8; Tier A queued for Owner approval (D84); capacity assumptions + per-mailbox; EDGAR email as founder setting; perishable-score note; LIA labelled project choice (L).

## Counter-evidence
1. CNIL allows B2B job-related email prospecting without consent if informed + easy objection — https://www.cnil.fr/fr/communication-electronique-quelles-regles
2. Follow-ups produce 42% of replies; avg reply 3.43% — https://instantly.ai/cold-email-benchmark-report-2026
3. LinkedIn-scraper alternatives still marketed; name the ban in the UI — https://nubela.co/blog/goodbye-proxycurl/ · https://brightdata.com/blog/web-data/proxycurl-alternatives

## Remaining weaknesses
ICP-fit-predicts-value figures vendor-only; freshness windows and N ≥ 7 cutoffs are L; watch-list refresh cost unmeasured; EDPB §4.4 not read in full; yield estimate vendor-based.
