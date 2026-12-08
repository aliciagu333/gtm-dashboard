/** sha256 hex of a string, for cassette keys and prompt hashes (eval tooling only, never shipped to the browser). */
import { createHash } from "node:crypto";

export function sha256Text(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}
