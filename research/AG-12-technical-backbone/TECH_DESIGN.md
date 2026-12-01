# GTM Dashboard — Tech design (for a non-technical owner)
> Serves: R9, R12, R23, R31, R32 · Evidence: AG-12 FINDINGS (C#) · L = judgment
> **Build spec (D100, D102):** the buildable version of this research is docs/spec/DATA_MODEL.md (schema; §3 superseded) and docs/spec/AGENTS.md. Where they differ, the spec wins.


## 1. Stack
| Piece | Pick | What it is | Why | Cost |
|---|---|---|---|---|
| Language | TypeScript | JavaScript with type checks that catch mistakes | very widely used (C29) | Free |
| App framework | Next.js | one project for web pages + server code | most common React framework (C29) | Free |
| Hosting | Vercel | puts the app online from GitHub | simplest deploys; time-limited functions (C24) so agents run elsewhere | Pro price unverified |
| Database + login | Supabase | hosted Postgres + sign-in | one service for data + auth (C29) | Pro $25/mo (C28) |
| Background jobs | Trigger.dev | runs long agent tasks with retries + schedules | no time limit, open source (C25) | $5 free credit; $10 Hobby |
| Runner-up | Inngest | similar job runner | 50k free, 5 concurrent steps (C26) | Free / $99 |
| LLM tracing | Langfuse | records every AI call (prompt, output, cost) | debugging + evals (C36) | Free 50k units/mo |
| CI | GitHub Actions | runs tests on each code change | free on public repos (C37) | Free |
Not recommended: Temporal (L); SMTP/app passwords (C11, C12).

## 2. Email path
Words: OAuth scope = a permission the user grants; sensitive = Google reviews the app (≤~10 days); restricted = review + paid annual security audit (CASA).
- Hackathon: Workspace founder → own Google Cloud project owned by the Workspace org (admin may need to allow restricted Gmail scopes), Internal, grant gmail.modify + calendar.events (C5). @gmail.com → Testing mode (warning, re-consent every 7 days, C6). Outlook → app in founder's own tenant, delegated Mail.Send + Mail.ReadWrite (C13).
- Open-source launch: setup wizard, each founder brings own Google/Microsoft app ($0, L).
- Hosted launch (L): Phase A gmail.send only + Gmail-filter forwarding of replies to an app inbound address + manual "replied" button; Phase B CASA Tier 2 (~$540–$720/yr, 1–3 weeks) + gmail.modify (C8, C9); Microsoft publisher verification (C14).
- Never use Gmail drafts as the "safe" option — drafts are restricted (C2).
- Every send: founder approval; ~30/day cap, randomly spaced in work hours (C19, L); opt-out + postal address (C21); SPF/DKIM/DMARC checked at setup (bulk-sender rules applied by default, L; C22); bounce/spam monitor auto-pauses (L).

## 3. Data model (Postgres; L on C30)
workspaces (owner, plan, daily_send_cap, daily_llm_budget) · companies (workspace_id, name, domain unique per workspace, segment, fit_score, status) · people (company_id, name, title, email, linkedin_url, role_tag, contact_status, do_not_contact) · sources (url, title, publisher, tier, fetched_at) · evidence_claims (subject_type/id, claim_text, quote ≤14 words, source_id, source_date, confidence, stated_or_inferred, created_by_run_id) · messages (person_id, channel, draft_text, final_text, claim_ids[], status, sent_at, provider_message_id, thread_id) · replies (message_id, received_at, text_summary, classification, handled) · meetings (person_id, deal_id, starts_at, booking_source, brief_id, transcript_ref, outcome, next_step) · deals (company_id, stage, amount_estimate, close_date, lost_reason) · lessons (statement, evidence ids, approved_by_founder, active) · runs (job_type, inputs, outputs, model, tokens, cost_usd, status, error, started_at) · suppressions (email, reason, date).
Duplicates: company = same registrable domain; person = email → LinkedIn URL → pg_trgm name similarity in same company (≥0.6 auto-merge, 0.3–0.6 human review; L).
Policy: Gmail content stays per workspace, never trains shared models (C16).

## 4. Integrations
Google Calendar free/busy + events (sensitive, C33) · founder's own Calendly/Cal.com link + webhook → meetings row (C31, C32) · transcripts v1 paste/upload (L), v2 Recall.ai ~$0.33 per 30-min call (C34); announce recording · CRM CSV first (L) · LinkedIn manual queue: copy text, profile link, "mark sent" (C35).

## 5. Ops, security, cost
Secrets only in Vercel/Trigger.dev env vars; encrypt OAuth refresh tokens (L) · replies + scraped pages untrusted, never trigger a send (C17) · every run in `runs` + Langfuse; GitHub Actions eval set on each change (L) · token cost per run, daily workspace budget, stop on budget (L) · delete-my-data button, privacy policy, public home page (needed for Google review, C4).

## 6. Build order (L)
1 Supabase schema + login; Internal Google OAuth (gmail.modify, calendar) · 2 Trigger.dev job: accounts + people → evidence_claims · 3 draft → approval queue → Gmail send with caps, opt-out, suppression · 4 reply capture + classification → suggested reply with booking link · 5 booking webhook → meetings → pre-meeting brief · 6 outcome logging → founder-approved lessons → next drafts · 7 runs/Langfuse, cost cap, eval workflow · 8 launch hardening: setup wizard, hosted Phase A/B. Steps 1–5 = hackathon critical path.
