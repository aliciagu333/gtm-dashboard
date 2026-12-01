# AG-6 Safety & governance for an AI outbound GTM agent
> Serves: R2, R23 · Run: 2026-11-30 · Saved by orchestrator from agent text return · Not legal advice; each operator is responsible for its own compliance.

Lens: these rules set a floor under the funnel — a burned domain, restricted LinkedIn account or regulator complaint takes meetings to zero.

## Conclusions
1. Founder approves every send by default — security guidance, not just preference (OWASP prompt injection + excessive agency; OpenAI keep tool approvals on; sending = "external communication" leg of the lethal trifecta). (C1, C2, C6, C7) High
2. One-by-one approval decays into rubber-stamping → risk-tiered batch queue (10–25 drafts) with evidence + draft claims inline; one-at-a-time for high-risk (new domain/segment, factual claims about prospect's company, money/price claims, EU/UK/CA recipients, drafts touched by inbound content); track edit/override rate. (C8, C9; design L) Med
3. Kill switch checked at send time, daily mailbox caps, append-only audit log (source URL per fact, prompt/model version, draft, edits, approver, timestamps, send result, opt-outs/complaints) — also answers GDPR source requests and feeds learning. (C2, C21) Med
4. All scraped pages, profiles, inbound replies are hostile input; filters aren't enough (best adaptive attack ~1.4–2.4% success after safeguards) — risk High. Architecture (design L, derived from S4 + OWASP): (a) quarantined tool-less reader returning schema-checked fields, (b) plan-then-execute, (c) no raw page text to drafting/sending as instructions, (d) no single context with private data + arbitrary fetch + send. (C1, C3–C7) High
5. Deliverability: all senders — Gmail spam <0.1%, never ≥0.3%; SPF or DKIM; Yahoo <0.3%. Bulk senders (>~5k/day) — aligned DMARC, one-click unsubscribe, Yahoo 2-day unsubscribe, Outlook rejects unauthenticated since 2025-05-05. We apply bulk rules to everyone by default (L). Bounces <2% (vendor norm). (C10–C13) High rules / Med bounce
6. One global do-not-contact list across channels, keyed on person/email/domain, suppressed records never deleted; honor opt-outs within 48h (ideally immediately); "remove me / not interested / wrong person" = opt-out. (C11, C14b, C15, C16, C18) High
7. Each founder is data controller → compliance by default: GDPR Art 14 notice by first contact (identity, source, purpose, legitimate interest, retention, right to object); CNIL B2B rule (job-related, source + purpose, easy objection); KASPR fine shows failure modes (restricted data, auto-renewing retention, vague "public sources"); CCPA covers B2B but thresholds exclude most pre-PMF startups. (C16, C17, C20, C22, C23) High
8. Per-email legal floor: accurate headers, honest subject, identity, postal address, opt-out; CAN-SPAM no B2B exception, up to $53,088/email, not contractable away; CASL conspicuous publication with dated proof, up to C$10M; UK: exclude/flag sole traders. (C14b, C15, C18, C19) High
9. AI disclosure: not required (per current guidance) for AI-drafted, human-approved email; required for any agent conversing with prospects on its own (EU AI Act Art 50 from 2026-08-02; US state bot laws). (C24–C26) Med
10. LinkedIn stays manual: tool drafts and opens the profile; human sends. (C27) Med

## Claims
| C# | Claim | Source | Date | Tier | n | Stated/Inferred | Conf |
|---|---|---|---|---|---|---|---|
| C1 | Indirect prompt injection via external content; no foolproof prevention; mitigations: least privilege, segregate untrusted content, human approval for high-risk actions, adversarial testing | S1 OWASP | 2025 | T1 | n/a | Stated | High |
| C2 | Excessive agency: minimal tools, human approval for high-impact actions, authorization in code; logging/rate limiting limit damage only | S2 OWASP | 2025 | T1 | n/a | Stated | High |
| C3 | Browser-agent attack success after safeguards 1.4–2.4% (8–13.8% model-only), adaptive attacker; 1% still meaningful | S3 Anthropic | 2025-11-24 | T2 self-report | ~2,200–3,200 attempts/bar | Stated | Med |
| C4 | Six design patterns (action-selector, plan-then-execute, map-reduce, dual LLM, code-then-execute, context-minimization) | S4 via S5 | 2025-06 | T1 academic | n/a | Stated | High |
| C5 | Lethal trifecta = private data + untrusted content + external communication | S6 | 2025-06-16 | T3 | n/a | Stated | Med |
| C6 | OpenAI: untrusted input not in developer messages; schema-checked outputs; keep tool approvals on | S7 | 2026 | T1/T2 | n/a | Stated | High |
| C7 | Scrape + CRM + send agent has all three trifecta legs | S6+S2 | – | – | – | Inferred (L) | Med |
| C8 | Oversight decays to reflexive approval; human-in-loop raised uptake but lowered accuracy | S23 (secondary) | 2026-10-14 | T3 | 292 | Inferred transfer (decision task with algorithm advice, not message approval) | Low–Med |
| C9 | Design oversight around risk; override rate appears only as a review question (not a recommended metric) | S23 | 2026-10 | T3 | n/a | Stated | Low–Med |
| C10 | Gmail bulk ≈5,000+/day; SPF+DKIM, DMARC p=none aligned; spam <0.1%, never ≥0.3%; one-click for marketing; 48h recommended; rejections from Nov 2025 | S8 | refs Nov 2025 | T1 | n/a | Stated | High |
| C11 | Yahoo: <0.3% complaints; bulk DMARC, one-click, honor in 2 days | S9 | current | T1 | n/a | Stated | High |
| C12 | Outlook.com >5k/day must pass SPF/DKIM/DMARC; rejected from 2025-05-05 | S10 | 2025-04-30 | T1 | n/a | Stated | High |
| C13 | Avg reply 3.43%; 58% of replies from step 1; bounce <2%; ramp 5–10/day over 4–6 weeks | S24 | 2025 data | T2 | billions | Stated | Med |
| C14 | Practitioner norm 20–30 sends/mailbox/day; secondary domains; weekly sample review | S25 | undated | T4 | none | Stated | Low |
| C14b | CAN-SPAM no B2B exception; headers, subject, ad disclosure, postal address, opt-out within 10 business days, works ≥30 days; up to $53,088; liability not contractable away | S11 FTC | Jan 2024 penalty | T1 | n/a | Stated | High |
| C15 | UK: corporate subscribers no PECR consent but identity + opt-out; sole traders need consent; LI test; keep suppression list | S15 ICO | 2026 | T1 | n/a | Stated | High |
| C16 | CNIL: B2B email without consent only if job-related, source + purpose disclosed, simple objection | S14 CNIL | 2026-06-10 | T1 | n/a | Stated | High |
| C17 | KASPR fined €240k: restricted data, 5-yr auto-renewing retention, late notice, vague source answer | S17 CNIL | 2024-12-19 | T1 | 1 case | Stated | High |
| C18 | CASL conspicuous publication conditions; ID + unsubscribe; stop within 10 business days | S12 | current | T1 | n/a | Stated | High |
| C19 | CASL max C$1M individual / C$10M others per violation | S13 | 2025-06-20 | T1 | n/a | Stated | High |
| C20 | GDPR Art 14 information duties, by first communication / ≤1 month | S16 | law | T1 | n/a | Stated | High |
| C21 | Per-fact source logging lets founder answer Art 14/15 source questions | S16+S17 | – | – | – | Inferred (L) | Med |
| C22 | CCPA thresholds (≥$26.625M revenue, or ≥100k CA residents, or ≥50% revenue from data); B2B covered since 2022-12-31 | S18 | current | T1 | n/a | Stated | High |
| C23 | CCPA ADMT "significant decisions" exclude advertising alone; ADMT compliance 2027-01-01 | S19 | 2025-09 | T3 | n/a | Stated | Med |
| C24 | EU AI Act Art 50 applies 2026-08-02 (legacy marking to 2026-12-02): inform people interacting with AI; generative providers mark outputs | S20, S21 | 2026-08 | T3 ×2 (law firms; Act text not cited) | n/a | Stated | Med |
| C25 | Art 50(1) appears not to cover a human sending AI-drafted email | S21 | 2026 | T3 | n/a | Inferred by source | Low–Med |
| C26 | US bot laws (CA, Utah, Maine, NJ) target one-to-one bot interactions; FTC: disclose AI if unexpected and material | S22 | 2026-01-21 | T3 | n/a | Stated | Med |
| C27 | LinkedIn User Agreement (2026-03-24) prohibits scraping, bots, contact import, automated messaging | S26 (S27 unreadable) | 2026-03 | T3 summary | n/a | Stated | Med |

## Exploration
Audit log is a growth asset (credibility + clean learning data). Inbound replies are the riskiest injection surface → triage only classifies. Easy opt-out protects meetings (fewer spam clicks). Enterprise gateways (Proofpoint, Mimecast) filter bulk-looking mail → low-volume plain text for H3 banks. OSS tool calling a model API is likely a deployer, not an Art 50(2) provider.

## Surprises
Safeguards cut injection 5–7x, not to zero. Gmail's internal target is 0.1%, a third of the quoted 0.3%. CAN-SPAM penalty applies to B2B. CNIL penalized a vague "public sources" answer.

## Counter-evidence searched
No credible data that autonomous sending beats approved sending on meetings (a gap, not proof). Approval can lower accuracy → risk-tiered batches. "Public B2B data is fine" fails for restricted data/auto-renewing retention. Art 50 not postponed (except legacy marking).

## What would change our strategy
Regulator treats AI-drafted human-approved email as a bot → default AI footer. ICO post-DUAA guidance changes → revise UK rules. Verified injection resistance <0.1% → loosen quarantine for low-risk fields only. >5k/day sends → bulk rules hard. In-product data on batch vs one-by-one approval.

## Unanswered / weak
Effect of approval gates on meetings; domain-burn rates; LinkedIn primary page unread; 2025/26 CAN-SPAM inflation adjustment; Germany (UWG §7), Australia, other EU states (treat as consent-required, L); 292-person study unread; real email-injection incidents.
