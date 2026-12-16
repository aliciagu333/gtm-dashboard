// SEC-49 re-test at BP-23: the "Your data" page's plain list of where data lives names Google
// (Gmail and Drive) and Anthropic and what each processes.
//
// Module API: @/lib/rights/where-data-lives  WHERE_DATA_LIVES: { place, holds }[]  (the copy the page renders)
import { describe, it, expect } from "vitest";
import { WHERE_DATA_LIVES } from "@/lib/rights/where-data-lives";

describe("SEC-49 (BP-23) the data page names every processor", () => {
  it("this device, Google Drive, Gmail and Anthropic are listed with what each holds or processes", () => {
    // @spec: docs/spec/BUG_PREVENTION.md SEC-49 "Given the privacy policy and data-use notice, When checked, Then both name the mail provider and what it processes"
    const text = WHERE_DATA_LIVES.map((w) => `${w.place}: ${w.holds}`).join("\n");
    expect(text).toMatch(/this device/i);
    expect(text).toMatch(/Google Drive/);
    expect(text).toMatch(/Gmail/);
    expect(text).toMatch(/Anthropic/);
    for (const w of WHERE_DATA_LIVES) expect(w.holds.length, w.place).toBeGreaterThan(20);
    expect(text).toMatch(/do-not-email|opted out/i); // what deletion keeps (D561)
  });
});
