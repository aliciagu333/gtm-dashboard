# AG-12-technical-backbone — Brief
> Serves: R9, R12, R23, R31, R32 · Phase: P2 · Template: research/_BRIEF_TEMPLATE.md (D63) · Rules: _AGENT_RULES.md

## Questions
1. FIRST: Gmail access for an open-source multi-user app: restricted scopes (gmail.readonly/compose/modify), gmail.send (sensitive), verification + CASA security assessment cost/time; options: self-host with own Google Cloud project (100-user testing limit, unverified app warning), SMTP/app passwords, drafts-only via compose. Same for Outlook/Microsoft Graph. Recommend a path for the hackathon and for launch.
2. Stack for a non-coder building with Claude Code: framework, database, hosting, auth, background job runtime for long-running agents (e.g. Next.js + Postgres/Supabase + a queue like Inngest/Trigger.dev/temporal) — compare on simplicity, cost, Claude Code familiarity.
3. Data model with provenance (companies, people, evidence claims with source/quote/date/confidence, messages, replies, meetings, deals, lessons) + entity matching.
4. Integrations: Google Calendar, booking, meeting recorder/transcripts APIs, CRM export; LinkedIn = manual queue only.
5. Evals/run-log infrastructure, CI (GitHub Actions), secrets, security/privacy basics, cost monitoring.

## Metric definitions
Judge recommendations by their effect on qualified meetings booked and deals closed (north star), and name the exact metric each source uses.

## Evidence bar
STANDARDS §7: High needs ≥2 independent sources incl. one T1/T2; record n, period, audience.

## Counter-evidence to seek
At least 2 targeted searches for results contradicting the expected answer.

## Legal / platform floor
Note any laws or platform terms that bound the answer.

## Exploration (~20%)
Off-brief findings that would change the strategy.

## Deliverables
FINDINGS.md, SOURCES.md. Deliverable: TECH_DESIGN.md (recommended stack + data model + Gmail path + build order), written for a non-technical owner with one-line definitions.

## Done when
Every question answered or listed under Unanswered / weak; claims 100% tagged; independent AUDIT done and fixes applied.
