# AG-21 audit: independent fact-check
> 2026-12-01 · 34 web calls · Verdict: **Pass with fixes** (all applied 2026-12-01; SOURCES rebuilt with URLs)

## Claim table
| C# | Verdict | Corrected |
|---|---|---|
| C1 | Wrong (outdated) | ~$2.8M median revenue at Series A (2025), up from $2.3M |
| C2 | Verified → High | Gartner 5–16, up to 4 functions; Forrester 13 internal + 9 external |
| C3 | Verified, Med | −59% / +20%, n=632, single survey |
| C4 | Partly | 19% report vs 18% highlights; 655K opps |
| C5 | Verified (quotas) | Targets, not attainment |
| C6 | Partly → L | Kellogg argues against 1/win rate (~2.9x example) |
| C7 | Partly | "114% more likely" to reach DocuSign; vendor |
| C8 | Verified (opinion) | Timing only |
| C9 | Partly | Partner referral; same vendor as C4 |
| C10–C12 | Verified | Gmail: personal Gmail, per primary domain; 48h "must" vs FAQ "recommend" |
| C13 | Verified, scope | Outlook.com consumer; reject from 2025-05-05 |
| C14 | Partly, Low | No published LinkedIn number |
| C15 | Partly | SOC 2 + questionnaire; DPA = L |
| C16 | Verified | ITSMA 1:1 / 1:few / 1:many |
| C17 | Partly | Vendor; self-contradictory 5x vs 480% |
| C18, C20 | Not found → L | — |
| C19 | Verified (definition) | — |

## Product-rule check
Owner-only approval correct (D79/D81/D84 cited); D83 correct; volume ≤30/day ramp from 10, lower only; per-domain volume guard and no mailbox rotation added; opt-outs stricter than Google FAQ; "meets N of 10"; LinkedIn gap in champion detection closed.

## Counter-evidence
1. Coverage is not the inverse of win rate (Kellogg, ~2.9x example) → 5x is a ceiling to test.
2. Buying groups may exceed 3–5 contacts (Forrester 13 + 9) → 3–5 is a mid-market default.
3. Benchmarks are quotas or vendor-run → replace with founder's own outcomes as n grows.

## Weaknesses
Gartner tailoring single self-report survey; no Series A reply/meeting rates; 48h/one-click rule covers subscribed mail (ours is a policy choice); MEDDPPICC field list not read; C14–C16 secondary sources.
