// Contracts wave CT-W (D203): the migration plan for every remaining prompt. Each prompt owns a
// fixed block of migration version numbers, so parallel branches never pick the same number and
// no branch renumbers at merge time. The runner (src/lib/db/migrate.ts) applies every missing
// version in ascending order, so a gap left by an unmerged prompt is harmless: when that prompt
// merges later its migration is applied on the next open.
//
// Rules (checked by tests/unit/contracts/migration-plan.test.ts against src/lib/db/migrations.ts):
// 1. A migration with version v belongs to the prompt whose block holds v, and every table it
//    creates is one this plan gives that prompt (a new table: add it here in the same PR, D#).
// 2. A prompt's migration may alter or reference (foreign key, trigger) only tables created at a
//    lower version. Its `uses` list names those tables; when their owner is not merged yet, that
//    owner is a merge gate of the prompt in docs/build_queue.json (merges_after), and nothing else is.
// 3. Tables stay with their home prompt, which keeps its tests-first proof (Tier 1); this file
//    fixes only names, numbers and ownership, not columns (DATA_MODEL.md has the columns).

export interface MigrationOwner {
  /** Prompt that owns the block. */
  prompt: string;
  /** Versions this prompt may use (first is the expected one; the rest are spares). */
  versions: readonly number[];
  /** Tables the prompt creates. */
  creates: readonly string[];
  /** Other prompts' tables it alters or references. */
  uses: readonly string[];
}

/** Already on main or fixed on open branches before this plan (D316, D347, D358, D368; numbers as on bp-05a, PR 85). */
const FIXED: readonly MigrationOwner[] = [
  { prompt: "BP-01a", versions: [1], creates: ["app_meta", "audit_heads", "audit_log", "diagnostics", "idempotency_keys", "memberships", "settings_local", "workspaces"], uses: [] },
  { prompt: "BP-01b", versions: [2], creates: ["backups", "devices"], uses: [] },
  { prompt: "BP-03a", versions: [3, 4, 5], creates: ["agent_outputs", "agent_runs", "job_heartbeats", "jobs", "agent_questions"], uses: [] },
  { prompt: "BP-03d", versions: [6], creates: ["batch_items", "batch_shapes", "bulk_runs", "cost_ledger", "scheduled_heartbeats"], uses: ["workspaces"] },
  { prompt: "BP-03e", versions: [7], creates: ["mailboxes", "replies", "reply_bodies", "reply_checks", "send_contents", "sends"], uses: [] },
  { prompt: "BP-03b", versions: [8], creates: ["evidence_claims", "sources"], uses: [] },
  { prompt: "BP-03c", versions: [9], creates: [], uses: ["evidence_claims", "sources"] },
  { prompt: "BP-04a", versions: [10], creates: [], uses: ["memberships", "workspaces"] },
  { prompt: "BP-04b", versions: [11], creates: ["agent_configs", "icp_criteria", "icp_rubrics", "stage_rules", "user_settings", "workspace_stage_history"], uses: ["memberships", "workspaces"] },
  {
    prompt: "BP-05a",
    versions: [12],
    creates: ["account_status_history", "accounts", "criterion_checks", "founder_pepper", "people", "segments", "step0_inputs", "suppression_global", "workspace_dnc"],
    uses: ["agent_configs", "replies", "sends"],
  },
];

/** Remaining prompts in build order, from DATA_MODEL.md and each prompt's migration line. */
const PLANNED: ReadonlyArray<Omit<MigrationOwner, "versions">> = [
  { prompt: "BP-05b", creates: [], uses: ["segments", "accounts"] },
  { prompt: "BP-06", creates: ["events", "proof_items", "account_hypotheses"], uses: ["accounts", "people"] },
  { prompt: "BP-07", creates: ["voice_profiles", "sequences", "sequence_steps", "message_bodies", "legal_identity"], uses: ["accounts", "people", "sends", "replies"] },
  { prompt: "BP-08", creates: ["review_actions"], uses: ["accounts", "user_settings"] },
  { prompt: "BP-09", creates: ["approvals", "bulk_batches", "notifications_outbox"], uses: ["sequences", "sequence_steps", "accounts", "message_bodies", "review_actions", "workspaces", "people", "memberships"] },
  { prompt: "BP-10", creates: ["first_value_runs"], uses: ["accounts", "sequences", "sequence_steps", "message_bodies", "workspaces"] },
  { prompt: "BP-11", creates: ["opt_out_events", "sending_domains"], uses: ["people", "suppression_global", "workspaces", "mailboxes", "replies"] },
  { prompt: "BP-12a", creates: ["send_counters", "health_events"], uses: ["workspaces", "mailboxes", "sending_domains", "sends", "sequences", "sequence_steps"] },
  { prompt: "BP-12b", creates: [], uses: ["accounts", "people", "sequences", "sequence_steps"] },
  { prompt: "BP-13", creates: [], uses: ["sends", "people", "settings_local"] },
  { prompt: "BP-13b", creates: [], uses: ["backups"] },
  { prompt: "BP-14", creates: ["linkedin_actions"], uses: ["user_settings", "sequence_steps", "replies", "people"] },
  { prompt: "BP-15", creates: ["reply_drafts"], uses: ["replies", "approvals", "workspace_dnc", "accounts", "people"] },
  { prompt: "BP-16", creates: ["meetings", "booking_emails", "meeting_suggestions"], uses: ["accounts", "people", "workspaces", "sends"] },
  { prompt: "BP-17", creates: ["meeting_kits", "meeting_outcomes", "deals"], uses: ["meetings", "accounts"] },
  { prompt: "BP-18", creates: [], uses: ["deals", "proof_items"] },
  { prompt: "BP-19", creates: ["lessons", "lesson_decisions", "learning_canaries", "learning_weeks", "learning_settings"], uses: ["stage_rules", "sequences", "events"] },
  { prompt: "BP-20", creates: ["judge_reports"], uses: [] },
  { prompt: "BP-23", creates: ["notif_prefs", "dsr_requests", "erasure_log"], uses: ["memberships"] },
  { prompt: "BP-24", creates: [], uses: [] },
  { prompt: "BP-25", creates: ["account_follows", "champion_moves", "source_limits", "founder_imports"], uses: ["accounts", "account_hypotheses", "approvals", "sequences", "people"] },
  { prompt: "BP-26", creates: ["tasks", "track_items"], uses: ["mailboxes", "sends", "accounts", "people", "replies", "reply_checks", "workspaces"] },
  { prompt: "BP-27", creates: ["objections", "winloss_records", "kit_questions", "stage_pattern_flags", "kit_artifacts"], uses: ["deals", "meeting_outcomes", "meeting_kits", "meetings", "workspaces", "accounts", "agent_runs"] },
  { prompt: "BP-28", creates: ["proposals", "config_changelog"], uses: ["agent_configs"] },
  { prompt: "BP-29", creates: ["saved_views"], uses: ["people", "notif_prefs"] },
  { prompt: "BP-30", creates: ["call_consents", "meeting_recordings", "rehearsal_sessions", "rehearsal_turns", "enrichment_runs"], uses: ["meetings", "meeting_kits"] },
  { prompt: "BP-31", creates: [], uses: [] },
  { prompt: "BP-32", creates: ["owner_delegations", "owner_away", "owner_requests", "owner_handoffs", "coaching_notes"], uses: ["memberships", "workspaces", "accounts"] },
  { prompt: "BP-33", creates: ["signoff_shares", "signoff_decisions"], uses: [] },
];

/** Versions per remaining prompt: one expected migration plus two spares. */
export const BLOCK_SIZE = 3;
export const FIRST_PLANNED_VERSION = 13;

export const MIGRATION_PLAN: readonly MigrationOwner[] = [
  ...FIXED,
  ...PLANNED.map((p, i) => ({
    ...p,
    versions: Array.from({ length: BLOCK_SIZE }, (_, k) => FIRST_PLANNED_VERSION + i * BLOCK_SIZE + k),
  })),
];

/** The prompt whose block holds this version, or undefined. */
export function ownerOfVersion(version: number): MigrationOwner | undefined {
  return MIGRATION_PLAN.find((o) => o.versions.includes(version));
}

/** The prompt that creates this table, or undefined. */
export function ownerOfTable(table: string): MigrationOwner | undefined {
  return MIGRATION_PLAN.find((o) => o.creates.includes(table));
}

/** Prompts whose tables `prompt` alters or references: its only schema merge gates. */
export function schemaGates(prompt: string): string[] {
  const me = MIGRATION_PLAN.find((o) => o.prompt === prompt);
  if (!me) return [];
  const gates = new Set<string>();
  for (const t of me.uses) {
    const o = ownerOfTable(t);
    if (o && o.prompt !== prompt) gates.add(o.prompt);
  }
  return [...gates];
}
