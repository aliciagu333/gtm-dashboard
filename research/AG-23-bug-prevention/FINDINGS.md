# AG-23 Bug prevention — Findings
> Serves: R12, R20, R34 · Decisions: D107 · Format: STANDARDS §10 · Date: 2026-12-01 · Domain files: FINDINGS_A_FRONTEND, FINDINGS_B_DATA_AUTH, FINDINGS_C_EMAIL_JOBS, FINDINGS_D_AGENTS, FINDINGS_E_BUILDER_SECURITY

## Conclusions (evidence unless marked L)
1. **457 bugs catalogued** across 5 domains (UI 90 · DB 88 · EM/JOB 106 · AI/WEB 94 · CC/SEC 79), each with a failure scenario in this product, a prevention rule, a Given/When/Then proof test, a source tier and confidence. About 70 rows are judgment (L) and say so. The register with home prompts is docs/spec/BUG_PREVENTION.md.
2. **The most dangerous class is "emails a real person wrongly":** double-send on retry (Gmail has no idempotency key; Trigger.dev keys dedupe triggers, not side effects), replies Gmail files as Spam never forwarded, scanners firing unsubscribe links, a complaint gate that reads "no data" as 0%, silent OAuth token death, staging jobs overwriting production schedules, forged inbound replies, reschedule events read as cancellations (C).
3. **The second is "one workspace sees or does another's work":** tables or SECURITY DEFINER functions without row security, the service-role key in the wrong client, roles read from user-editable metadata, server actions with no role check behind a hidden button, a CDN caching a page that sets the login cookie (A, B, E).
4. **AI-specific:** injected text in a page or reply steering the writer or triage, quote checks passing on hidden text, wrong-entity matches, refusals and max_tokens parsed as success, cost caps enforced after the spend, telemetry leaking personal data, retired model IDs (D).
5. **How AI coding agents fail:** saying "done" without running, weakening or special-casing tests, over-mocking, hallucinated packages, later prompts silently breaking earlier features (E). Evidence: giving the agent human- or spec-written tests improves results 8–38%, while agent-run TDD showed no benefit; LLM reviewers caught 42–65% of test-cheating. Hence locked spec-derived tests, hooks and mutation testing, not trust (E).
6. **Spec changes required** (recorded in D107): email-code sign-in, send outbox with an unknown state, POST-only unsubscribe, complaint fallback signal, daily reply-capture test email, no AI-guessed region, code-decided reply stops, and 12 build rails (BR-1…BR-12).

## Exploration, surprises, counter-evidence, unanswered
Each domain file has these sections. Cross-domain highlights: the Next.js 16 `middleware.ts` → `proxy.ts` rename silently stops session refresh; Supabase passkeys are beta; a 2026 Supabase manual-identity-linking takeover; strict schemas return `{}` for map objects ("Meets 0 of 10"); newer tokenizers produce ~30% more tokens; Google granular consent lets users untick gmail.send.
**Unanswered / weak (follow-ups):** email-reply injection case studies; robots.txt legal status; EU/CNIL tracking-pixel rules; RFC 7208 void-lookup limit; Google granular consent details; a spike to confirm Gmail keeps an app-supplied Message-ID and that a Bcc capture copy works. The search budget ran out for two agents; rows depending on these are marked L.

## What would change our strategy
If the Bcc proof-of-send spike fails, unknown sends always need the Owner's decision (slower, still safe). If a beta founder's replies land in Spam often, Phase B read access (F-S9-06) moves earlier.
