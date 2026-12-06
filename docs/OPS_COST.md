# Cost and operations defaults
> Purpose: internal defaults for spend, model use, operations, incidents and the P7 targets; tool choices in docs/spec/TOOL_CHOICES.md · Load: warm (read by BP-03b, BP-03d, BP-09b, BP-13b, BP-19, BP-20) · Updated: 2026-12-01 · Decisions: D112, D113, D114 · All numbers are our estimates (L) unless sourced; editable in config

## 1. Per-account AI cost (from AGENTS §2 estimates; replaced by Langfuse medians after 50 runs)
| Step | Estimate per account |
|---|---|
| Researcher (agent 3) | $0.25–0.60 |
| Verifier, Why writer, contact finder (agents 4–6) | ~$0.06 |
| Email verification (ZeroBounce, ~2 contacts) | ~$0.03 |
| Sequence drafter + reviewer ×3 (agents 7–8) | ~$0.18 |
| **Total per researched account** | **~$0.55–0.90** |
| Meeting kit (agent 11), per meeting | $0.25–0.45 |
| Reply triage + draft, per reply | ~$0.03 |

At full ramp (30 emails a day ≈ 5 new accounts a day, researched at 1.5×), one workspace spends about **$4–7 a day** on AI.

## 2. Spend defaults
- **Daily cost cap per founder:** $3 default (BP-03d, D167: about the Max 5x monthly API credit spread over a month; Settings → Cost, the Owner changes it); discovery stops at 80%, research and drafting at 100%; triage, opt-outs and kits never stop (AGENTS §5).
- **First bulk run:** at most 10 accounts (GC-G3).
- **Instance safety cap:** total model spend above $150 a day across all workspaces pages Alicia and pauses discovery jobs instance-wide.
- **Batch API** for every non-urgent job (universe, watch list, nightly evals): half price.
- **Fixed platform cost at beta scale** (10 founders): about **$390–430 a month** (TOOL_CHOICES.md total), plus payment fees once agencies pay.

## 3. Model use
- Tiers from config (AGENTS §0): Small for QX, triage, verifier, tips; Mid for researcher planning, writers, drafter, kits prefill; Large for the reviewer, lessons auditor and kit builder.
- A model change follows BP-20: regression + red team, then a 20%-of-sends canary, then full rollout after 7 clean days.

## 4. Operations
| Area | Default |
|---|---|
| Environments | Production and staging (separate projects, keys, OAuth clients); previews on staging data with the mail sink (BR-6) |
| Deploys | Through CI only; production needs Alicia's click; migrations forward-only, expand-then-contract |
| Monitoring | Sentry (masked) for errors; Better Stack for uptime (app, unsubscribe POST, inbound, booking webhooks) and job heartbeats |
| Alerts to | Alicia (email + phone app), with a plain-language runbook link |
| Backups | Supabase PITR 7 days on production; suppression-event log off-database; quarterly restore drill on staging |
| Key rotation | Every 6 months, and at once after any suspected leak; tested on staging first |
| Traces | Langfuse Cloud EU with app-side masking; self-host on a production-grade deployment by P8 (D114) |

## 5. Incident playbook (summary; full runbook in docs/ops/RUNBOOK.md, BP-09b)
1. **Anything that could email the wrong person** (double send, sends after a reply, opt-out missed): set the instance kill switch, then investigate. Sends stop within 1 minute (GC-I2).
2. **Deliverability alarm** (bounce >2%, complaints ≥0.1%): automatic pause already happened; Owner checklist before resume.
3. **Mail provider disconnect** (SEC-48): sends paused automatically; check provider status; switch to the fallback provider through the adapter if it lasts more than 24 hours.
4. **Data exposure suspicion:** revoke keys, rotate, check the audit chain, notify per GDPR within 72 hours if personal data was exposed.
5. **After every incident:** a regression case in E10 and a D# with the cause and the fix.

## 6. P7 beta targets (set here, per ROADMAP)
| Kind | Target |
|---|---|
| North star | Qualified meetings held per 100 accounts contacted: ≥1.5 at seed (STAGE_PLAYBOOKS §7 reference ~1.3–1.7 average); pre-seed: ≥1 rung-2 commitment per 10 held meetings (our estimate) |
| Founder time | Daily session ≤20 minutes (DESIGN_BRIEF); first value <5 minutes |
| Usability | Core tasks ≥80% unaided; UX-Lite ≥80 or SUS ≥68 (ROADMAP P4a gate) |
| Guardrails (all must hold) | 0 unapproved sends; 0 double sends; 100% of opt-outs suppressed within 1 minute; bounce <2%; complaints <0.1%; 0 cross-workspace data leaks; 0 LinkedIn requests |
