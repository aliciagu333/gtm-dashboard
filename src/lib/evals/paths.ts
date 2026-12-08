/** Where the eval sets live: tests/evals at the repo root (eval tooling only, never shipped to the browser). */
import path from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const EVALS_DIR = path.join(REPO_ROOT, "tests", "evals");
