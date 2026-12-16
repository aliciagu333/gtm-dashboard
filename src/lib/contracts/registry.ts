// The list of interface contracts (D184, docs/DEPENDENCY_AUDIT.md "Contracts"). A consumer
// prompt may start building against a contract once it is on main; it merges only after its
// "merges after" prompts (DEPENDENCY_AUDIT.md DAG table). The home prompt's real module must
// pass the same conformance suite as the fake: once any realModules file exists, or the home
// prompt is logged passing, tests/unit/contracts/<name>.real.test.ts must exist
// (tests/unit/contracts/registry.test.ts checks this). A builder that picks another path
// updates realModules here in the same PR.

export interface ContractEntry {
  /** Test file stem: tests/unit/contracts/<name>.test.ts (fake) and <name>.real.test.ts (real). */
  name: string;
  /** The contract's types: src/lib/contracts/<file>.ts. */
  file: string;
  /** The prompt that builds the real implementation. */
  home: string;
  /** Where the real implementation lives once built. */
  realModules: readonly string[];
  /** Prompts that build against the contract. */
  consumers: readonly string[];
}

export const CONTRACTS: readonly ContractEntry[] = [
  {
    name: "research",
    file: "research",
    home: "BP-03b",
    realModules: ["src/lib/research/client.ts", "src/lib/research/store.ts"],
    consumers: ["BP-03c", "BP-04a", "BP-05a", "BP-06", "BP-25"],
  },
  {
    name: "qx",
    file: "qx",
    home: "BP-03c",
    realModules: ["src/lib/compliance/qx.ts"],
    consumers: ["BP-04a", "BP-05a", "BP-06", "BP-15", "BP-17", "BP-20", "BP-30"],
  },
  {
    name: "setup-steps",
    file: "setup-steps",
    home: "BP-04a",
    realModules: ["src/lib/setup/registry.ts"],
    consumers: ["BP-04b", "BP-05a", "BP-11", "BP-16"],
  },
  {
    name: "stage-config",
    file: "stage-config",
    home: "BP-04b",
    realModules: ["src/lib/stage/config.ts"],
    consumers: ["BP-05a", "BP-05b", "BP-07", "BP-08", "BP-18", "BP-19"],
  },
  {
    name: "suppression-check",
    file: "suppression",
    home: "BP-05a",
    realModules: ["src/lib/suppression/check.ts"],
    consumers: ["BP-07", "BP-11", "BP-12a", "BP-13", "BP-14", "BP-15", "BP-25", "BP-26"],
  },
  {
    name: "suppression-write",
    file: "suppression",
    home: "BP-11",
    realModules: ["src/lib/suppression/suppress.ts"],
    consumers: ["BP-13", "BP-14", "BP-15"],
  },
  {
    name: "restore-hold",
    file: "restore-hold",
    home: "BP-13",
    realModules: ["src/lib/suppression/restore-hold.ts"],
    consumers: ["BP-13b"],
  },
  // Contracts wave CT-W (D203): every remaining cross-prompt seam, read through
  // src/lib/contracts/providers.ts so consumers never wait for their home prompt to merge.
  {
    name: "approvals-read",
    file: "approvals",
    home: "BP-09",
    realModules: ["src/lib/approval/read.ts"],
    consumers: ["BP-10", "BP-11", "BP-12a", "BP-12b", "BP-15"],
  },
  {
    name: "send-gate",
    file: "send-gate",
    home: "BP-12a",
    realModules: ["src/lib/send/gate.ts"],
    consumers: ["BP-08", "BP-11", "BP-12b", "BP-13", "BP-14", "BP-15", "BP-26"],
  },
  {
    name: "legal-identity-read",
    file: "legal-identity",
    home: "BP-07",
    realModules: ["src/lib/compliance/legal-identity.ts"],
    consumers: ["BP-11", "BP-12a", "BP-12b", "BP-13"],
  },
  {
    name: "notify-founder",
    file: "notify",
    home: "BP-09",
    realModules: ["src/lib/notify/notify.ts"],
    consumers: ["BP-13", "BP-15", "BP-16", "BP-17", "BP-19", "BP-23"],
  },
  {
    name: "events-append",
    file: "events",
    home: "BP-06",
    realModules: ["src/lib/learning/events.ts"],
    consumers: ["BP-07", "BP-08", "BP-09", "BP-15", "BP-16", "BP-17", "BP-18", "BP-19", "BP-28"],
  },
  {
    name: "draft-input",
    file: "draft-input",
    home: "BP-06",
    realModules: ["src/lib/research/draft-input.ts"],
    consumers: ["BP-07", "BP-25"],
  },
  {
    name: "proof-policy",
    file: "draft-input",
    home: "BP-06",
    realModules: ["src/lib/research/proof-policy.ts"],
    consumers: ["BP-07", "BP-18"],
  },
  {
    name: "meetings-read",
    file: "meetings",
    home: "BP-16",
    realModules: ["src/lib/meetings/read.ts"],
    consumers: ["BP-15", "BP-17", "BP-18", "BP-19", "BP-26", "BP-30"],
  },
  {
    name: "deals-read",
    file: "deals",
    home: "BP-17",
    realModules: ["src/lib/pipeline/deals.ts"],
    consumers: ["BP-18", "BP-19", "BP-27"],
  },
  {
    name: "reply-intents",
    file: "replies",
    home: "BP-15",
    realModules: ["src/lib/replies/read.ts"],
    consumers: ["BP-19", "BP-26"],
  },
  {
    name: "learning-canary",
    file: "learning-canary",
    home: "BP-19",
    realModules: ["src/lib/learning/canary.ts"],
    consumers: ["BP-20", "BP-28"],
  },
];
