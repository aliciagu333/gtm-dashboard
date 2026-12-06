// The list of interface contracts (D172, docs/DEPENDENCY_AUDIT.md "Contracts"). A consumer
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
];
