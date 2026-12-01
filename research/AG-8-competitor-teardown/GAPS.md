# AG-8 Gaps — complaints we can fill, and match/beat/skip
> Serves: R7 · Run: 2026-11-30 · Effect judged on qualified meetings booked and deals closed. Claim IDs → FINDINGS.md. (L) = judgment.

## 1. What users/founders hate (evidence) → gap → our response
| # | Complaint (evidence) | Conf | Gap we fill | Expected effect on north star (L) |
|---|---|---|---|---|
| G1 | AI SDRs book nothing when "set and forget"; ~90% zero meetings (C15); 11x zero meetings after 90 days, poor email→meeting ratio (C13–C14) | Med-High | Founder approves every send; daily 10-min review queue with why-this-account evidence | Fewer sends, higher qualified-meeting rate per send |
| G2 | Generic/spammy AI copy, detected in first line (C14, C20, C26) | Med | Drafts grounded in cited evidence + founder voice samples; flag "generic" lines before approval | Higher reply rate; protects domain |
| G3 | Bad/stale contact data (C3, C25, C20) | Med | Verify emails before send; show evidence freshness date; BYO data APIs | Fewer bounces → deliverability → meetings |
| G4 | Credits expire / surprise burn / opaque pricing (C2, C6, C22) | Med-High | Open source, BYO keys, live cost-per-meeting meter; never auto-rerun paid enrichments | Adoption + retention (indirect) |
| G5 | Annual lock-ins, non-refundable prepaid, hard to cancel (C12, C14, C20, C21) | Med-High | No contract; local/own data, full export | Trust/adoption (indirect) |
| G6 | Long setup + months of tuning (C16, C21, C24) | Med | <10-min onboarding: URL + 1 sent email + ICP hypotheses → first evidenced drafts (beat AiSDR 15-min, C28) | Faster first meeting |
| G7 | Deliverability decay after volume pushes (C24, C27, S37 opinion) | Med | Low-volume by design; pre-flight SPF/DKIM/DMARC check; complaint-rate guard well below 0.3% | Sustained inbox placement |
| G8 | Black-box scoring/messaging, can't export data (C21) | Low | Every account/score shows sources; transparent learning log | Founder trust → more usage |
| G9 | AI can't handle complex qualification/objections (C25, C17) | Med | Don't let AI reply autonomously to warm leads; give founder reply drafts + objection prep | Higher meeting→opportunity conversion |
| G10 | (L) Most tools stop at the booked meeting (HubSpot Breeze offers pre-call briefs; founder talk tracks/objections through close not found); buyers want humans to validate at decision points (C19) | High (survey) / L (gap) | Per-meeting brief, talk track, discovery questions, objections, proof, next step — through close | Directly raises meeting→close |
| G11 | Signal tools priced for teams ($2.5K/mo+, $40K+/yr) (C31) | High | Free public-signal gathering (news, hiring, funding, launches, GitHub, docs) with citations | Better timing → more meetings |
| G12 | Slow reply handling loses deals (C16: reply within ~2 hrs) | Med | Reply alerts + suggested response within minutes; founder sends | Converts warm replies to meetings |

## 2. Match / Beat / Skip (L, grounded in claims above)
**Match (table stakes):** account + contact search via APIs (Apollo/Prospeo-class) with verification; CRM-lite pipeline + Attio/HubSpot sync; Gmail/Outlook sending with auth checks + unsubscribe; booking link (Cal.com/Calendly); call transcript import (Fathom/Granola); simple sequence with follow-ups.
**Beat (differentiators):** sourced evidence per account ("why them, why now"); founder-voice drafts with approve/edit queue; manual-LinkedIn copy-ready drafts; meeting-through-close prep pack per stage; outcome learning loop (which segment/angle/evidence → meeting → closed); transparent cost per meeting; MCP in/out.
**Skip:** proprietary contact database; LinkedIn automation (ToS/ban risk); autonomous AI replies; AI voice cold-calling (sounds fake, legal risk — C17); mailbox farms/warmup networks; forecasting/enterprise governance; ad-buying.

## 3. Risks to the wedge
- Bundlers (Apollo, Instantly, Attio, lemlist) add "AI agent" layers fast; HubSpot ships a Prospecting Agent (C32). Our moat must be meeting-to-close + learning, not drafting.
- If autonomous AI quality jumps, approve-every-send may look slow — keep review to one click.
