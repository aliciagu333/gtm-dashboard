// CC-10 re-test for BP-26 (D590): sends become provider-neutral. Every reader moves from
// gmail_message_id / thread_id to provider_message_id / provider_thread_id, so no source file may
// still name the old send columns, and DATA_MODEL names the new tables and columns.
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((e) => {
    const p = path.join(dir, e);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|sql)$/.exec(p) ? [p] : [];
  });
}

describe("CC-10 (BP-26): provider-neutral send columns", () => {
  it("no source reads sends.gmail_message_id any more, and the new columns are used", () => {
    const src = files(path.join(ROOT, "src"));
    const texts = src.map((f) => ({ f: path.relative(ROOT, f), t: readFileSync(f, "utf8") }));
    // The migration that renames the column may name the old one; nothing else may.
    const readers = texts.filter(({ t }) => /\bgmail_message_id\b/.exec(t) && !/rename\s+column\s+gmail_message_id/i.exec(t)).map(({ f }) => f);
    expect(readers).toEqual([]);
    expect(texts.some(({ t }) => /\bprovider_message_id\b/.exec(t))).toBe(true);
    expect(texts.some(({ t }) => /\bprovider_thread_id\b/.exec(t))).toBe(true);
  });

  it("DATA_MODEL names tasks, track_items, mail_provider and the provider-neutral columns", () => {
    const dm = readFileSync(path.join(ROOT, "docs", "spec", "DATA_MODEL.md"), "utf8");
    for (const term of ["| tasks |", "| track_items |", "mail_provider", "provider_message_id", "provider_thread_id"]) expect(dm).toContain(term);
  });
});
