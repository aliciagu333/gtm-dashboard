// Contracts wave CT-W (D203): every page in src/app is a planned route, no route uses a path
// segment (static export, UI-32), the rail links point at planned routes, and every planned
// page whose home prompt is logged passing exists.
import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { ROUTES, TODAY_SECTIONS, SETTINGS_SECTIONS } from "@/lib/contracts/routes";
import { RAIL_ITEMS } from "@/lib/ui/permissions";
import { passingBpsFromBuildLog } from "../../../tooling/checks/bug-presence.mjs";

const pages: string[] = [];
const walk = (dir: string) => {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (f === "page.tsx") pages.push(p);
  }
};
walk("src/app");
const routeOf = (file: string) => "/" + path.relative("src/app", path.dirname(file)).split(path.sep).filter(Boolean).join("/");
const fileOf = (route: string) => path.join("src/app", ...route.split("/").filter(Boolean), "page.tsx");

describe("routes and nav slots (D203)", () => {
  it("every page in src/app is a planned route", () => {
    const planned = new Set(ROUTES.map((r) => r.path));
    for (const p of pages) expect({ page: routeOf(p), planned: planned.has(routeOf(p)) }).toEqual({ page: routeOf(p), planned: true });
  });

  it("no dynamic or intercepting route segments (static export, UI-32)", () => {
    for (const p of pages) expect(p).not.toMatch(/[[(@]/);
    for (const r of ROUTES) expect(r.path).not.toMatch(/[[(@:]/);
  });

  it("paths, Today sections and Settings sections are unique; every rail item has a route", () => {
    expect(new Set(ROUTES.map((r) => r.path)).size).toBe(ROUTES.length);
    expect(new Set(TODAY_SECTIONS.map((s) => s.id)).size).toBe(TODAY_SECTIONS.length);
    expect(new Set(SETTINGS_SECTIONS.map((s) => s.id)).size).toBe(SETTINGS_SECTIONS.length);
    for (const item of RAIL_ITEMS) expect({ item, routed: ROUTES.some((r) => r.rail === item) }).toEqual({ item, routed: true });
  });

  it("a route whose home prompt is logged passing has its page", () => {
    const passing: string[] = passingBpsFromBuildLog(process.cwd());
    for (const r of ROUTES) {
      if (passing.includes(r.home) && !r.removedBy) {
        expect({ route: r.path, page: existsSync(fileOf(r.path)) }).toEqual({ route: r.path, page: true });
      }
    }
  });
});
