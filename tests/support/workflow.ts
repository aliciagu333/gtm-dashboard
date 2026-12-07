// BP-09b: read a GitHub Actions workflow as text and split it into its jobs, the same way
// tests/unit/ci-shards.test.ts does (no YAML dependency: every new package costs a
// supply-chain review, BUILD_LESSONS). Comments are stripped so a comment that merely names
// a trigger or a command never satisfies or breaks an assertion.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./helpers";

export function workflowPath(name: string): string {
  return path.join(ROOT, ".github", "workflows", name);
}

export function readWorkflow(name: string): string {
  const p = workflowPath(name);
  if (!existsSync(p)) throw new Error(`.github/workflows/${name} does not exist yet`);
  return readFileSync(p, "utf8");
}

export function stripComments(text: string): string {
  return text.replace(/(^|[ \t])#.*$/gm, "$1");
}

/** The `on:` block of a workflow (comments stripped). */
export function triggers(text: string): string {
  const t = stripComments(text);
  const m = t.match(/^on:\s*\n((?:[ \t]+.*\n|\s*\n)*)/m) ?? t.match(/^on:\s*(\S.*)$/m);
  return m ? m[1] : "";
}

/** Map of job id -> job text (comments stripped), for jobs at two-space indent under `jobs:`. */
export function jobs(text: string): Map<string, string> {
  const t = stripComments(text);
  const start = t.search(/^jobs:\s*$/m);
  if (start === -1) return new Map();
  const body = t.slice(start).replace(/^jobs:\s*\n/, "");
  const out = new Map<string, string>();
  for (const chunk of body.split(/^ {2}(?=[A-Za-z0-9_-]+:\s*\n)/m)) {
    const m = chunk.match(/^([A-Za-z0-9_-]+):\s*\n/);
    if (m) out.set(m[1], chunk);
  }
  return out;
}

/** The `needs:` ids of a job (inline list or single id). */
export function needsOf(job: string): string[] {
  const inline = job.match(/^ {4}needs:\s*\[([^\]]*)\]/m);
  if (inline) return inline[1].split(",").map((s) => s.trim()).filter(Boolean);
  const single = job.match(/^ {4}needs:\s*([A-Za-z0-9_-]+)\s*$/m);
  if (single) return [single[1]];
  const block = job.match(/^ {4}needs:\s*\n((?: {6}- .*\n)+)/m);
  return block ? block[1].split("\n").map((l) => l.replace(/^\s*-\s*/, "").trim()).filter(Boolean) : [];
}

/** The job-level `if:` expression, or "" when absent. */
export function ifOf(job: string): string {
  const m = job.match(/^ {4}if:\s*(.+)$/m);
  return m ? m[1].trim() : "";
}
