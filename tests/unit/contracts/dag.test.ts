// The contract-first build order (D184): docs/build_queue.json holds, for every prompt not yet
// passing, when it may start (starts_after) and when it may merge (merges_after). This keeps
// that graph sound: known ids only, no cycles, a prompt never merges before what it started
// on, and every contract wave names contracts the registry knows (or lists for later).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { CONTRACTS } from "@/lib/contracts/registry";

interface Row {
  id: string;
  status: string;
  depends_on: string[];
  starts_after?: string[];
  merges_after?: string[];
  /** D203: providers whose real code some of this prompt's tests need; those tests run post-merge on main. */
  post_merge_needs?: string[];
}
interface Queue {
  prompts: Row[];
  contract_waves: Record<string, { status: string; contracts: string[] }>;
}
const q = JSON.parse(readFileSync("docs/build_queue.json", "utf8")) as Queue;
const ids = new Set(q.prompts.map((p) => p.id));
const waves = new Set(Object.keys(q.contract_waves));
const byId = new Map(q.prompts.map((p) => [p.id, p]));

describe("contract-first build order (docs/build_queue.json)", () => {
  it("every prompt not yet passing has starts_after and merges_after, naming only known prompts and contract waves", () => {
    for (const p of q.prompts.filter((r) => r.status !== "passing")) {
      expect({ id: p.id, starts: Array.isArray(p.starts_after), merges: Array.isArray(p.merges_after) }).toEqual({ id: p.id, starts: true, merges: true });
      for (const x of p.starts_after ?? []) expect({ id: p.id, x, known: ids.has(x) || waves.has(x) }).toEqual({ id: p.id, x, known: true });
      for (const x of p.merges_after ?? []) expect({ id: p.id, x, known: ids.has(x) }).toEqual({ id: p.id, x, known: true });
      expect(p.merges_after ?? []).not.toContain(p.id);
    }
  });

  it("a prompt merges only after every prompt it started on (starts_after prompts are also merge gates)", () => {
    const reach = (from: string, seen = new Set<string>()): Set<string> => {
      for (const m of byId.get(from)?.merges_after ?? byId.get(from)?.depends_on ?? []) {
        if (!seen.has(m)) {
          seen.add(m);
          reach(m, seen);
        }
      }
      return seen;
    };
    for (const p of q.prompts.filter((r) => r.status !== "passing")) {
      const gates = reach(p.id);
      for (const s of (p.starts_after ?? []).filter((x) => ids.has(x))) expect({ id: p.id, startedOn: s, gated: gates.has(s) }).toEqual({ id: p.id, startedOn: s, gated: true });
    }
  });

  it("the merge graph has no cycle, so a merge order exists", () => {
    const state = new Map<string, "visiting" | "done">();
    const visit = (id: string): boolean => {
      if (state.get(id) === "done") return true;
      if (state.get(id) === "visiting") return false;
      state.set(id, "visiting");
      const row = byId.get(id);
      const next = row?.status === "passing" ? [] : (row?.merges_after ?? []);
      const ok = next.every(visit);
      state.set(id, "done");
      return ok;
    };
    for (const id of ids) expect({ id, acyclic: visit(id) }).toEqual({ id, acyclic: true });
  });

  // D203: was "the CT-1 wave lists exactly the registry"; the contracts wave CT-W adds the rest
  // and supersedes CT-2/CT-3, so the waves together list exactly the registry, each name once.
  it("the contract waves together list exactly the contracts in src/lib/contracts/registry.ts", () => {
    const listed = Object.values(q.contract_waves).flatMap((w) => w.contracts);
    expect(listed.length).toBe(new Set(listed).size);
    expect([...listed].sort()).toEqual(CONTRACTS.map((c) => c.name).sort());
  });

  it("post_merge_needs names only known prompts (D203)", () => {
    for (const p of q.prompts.filter((r) => r.status !== "passing")) {
      for (const x of p.post_merge_needs ?? []) expect({ id: p.id, x, known: ids.has(x) }).toEqual({ id: p.id, x, known: true });
    }
  });
});

describe("contract-first build order keeps bug re-tests safe", () => {
  it("when a prompt re-tests a bug row homed in an earlier prompt, that home merges first or the re-test runs post-merge (D203)", () => {
    const plan = readFileSync("docs/BUILD_PLAN.md", "utf8");
    const order = [...plan.matchAll(/^\| (BP-[0-9]+[a-z]?) \|/gm)].map((m) => m[1]);
    const reg = readFileSync("docs/spec/BUG_PREVENTION.md", "utf8");
    const rows = reg.split("\n").filter((l) => l.match(/^\| (UI|DB|EM|JOB|AI|WEB|CC|SEC)-\d+ \|/) !== null);
    // D203 (plan item 4): a re-test of a row homed in an unmerged prompt runs post-merge on main,
    // so the home must be a merge gate OR a post_merge_needs provider (directly or transitively).
    const ancestors = (id: string, seen = new Set<string>()): Set<string> => {
      const row = byId.get(id);
      const next = row?.status === "passing" ? (row.depends_on ?? []) : [...(row?.merges_after ?? []), ...(row?.post_merge_needs ?? [])];
      for (const m of next) if (!seen.has(m)) { seen.add(m); ancestors(m, seen); }
      return seen;
    };
    const unsafe: string[] = [];
    for (const l of rows) {
      const cells = l.split("|").map((c) => c.trim());
      const [bug, home, also] = [cells[1], cells[2], cells[3]];
      for (const p of also.split(/[,\s]+/).filter((t) => t.startsWith("BP-") && t !== home)) {
        const row = byId.get(p);
        if (!row || row.status === "passing") continue;
        if (order.indexOf(home) > order.indexOf(p)) continue; // home comes later: the re-tester writes the test first
        if (!ancestors(p).has(home)) unsafe.push(`${bug}: re-tested in ${p}, homed in ${home}, but ${home} is not a merge gate of ${p}`);
      }
    }
    expect(unsafe).toEqual([]);
  });
});

describe("beta-ready first (D185)", () => {
  it("the beta-ready list is exactly the P6a prompts, and no P6a prompt waits to start or merge on a later wave", () => {
    const beta = q.prompts.filter((p) => (p as Row & { beta_ready?: boolean }).beta_ready).map((p) => p.id);
    const waveOf = (id: string) => (byId.get(id) as (Row & { wave?: string }) | undefined)?.wave;
    expect(beta).toEqual(q.prompts.filter((p) => waveOf(p.id) === "P6a").map((p) => p.id));
    const late: string[] = [];
    for (const id of beta) {
      const row = byId.get(id);
      for (const x of [...(row?.starts_after ?? []), ...(row?.merges_after ?? [])]) {
        if (ids.has(x) && waveOf(x) !== "P6a") late.push(`${id} waits on ${x} (${waveOf(x)})`);
      }
    }
    expect(late).toEqual([]);
  });
});
