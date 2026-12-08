// SEC-49 (home BP-11): mail data passes through a third party without disclosure. Browser-first
// (D118): the processors are Anthropic (AI, with the founder's own key) and Google (Gmail to send
// and read replies, Drive for backups); the privacy text and the data-use notice both name each
// one and what it processes, and say the makers receive nothing. One copy of the text, used by
// the BP-09b /privacy page and the data-use notice (no second copy to drift).
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { PRIVACY_TEXT, DATA_USE_NOTICE } from "@/lib/legal/privacy-text";

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? filesUnder(p) : [p];
  });
}

describe("SEC-49 the processors are named with what they process", () => {
  it("Gmail sending and reply reading, Drive backups and Anthropic AI are each described", () => {
    for (const text of [PRIVACY_TEXT, DATA_USE_NOTICE]) {
      expect(text).toMatch(/Gmail[^.]*(send|sends|sending)/i);
      expect(text).toMatch(/(read|reads|check|checks)[^.]*repl/i);
      expect(text).toMatch(/Drive[^.]*backup|backup[^.]*Drive/i);
      expect(text).toMatch(/Anthropic/);
    }
  });

  it("the privacy page and the data-use notice render the shared text, not a second copy", () => {
    const users = filesUnder(path.join(ROOT, "src")).filter((f) => /\.(tsx?|mts)$/.test(f) && readFileSync(f, "utf8").includes("privacy-text"));
    expect(users.some((f) => f.includes(path.join("app", "privacy")))).toBe(true);
    expect(users.length).toBeGreaterThanOrEqual(2);
  });
});
