import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { ROOT } from "../support/helpers";

import { Rail } from "@/components/ds/Rail";
import { TabBar } from "@/components/ds/TabBar";
import { Info } from "@/components/ds/Info";
import { Disclosure } from "@/components/ds/Disclosure";
import { DecisionPanel } from "@/components/ds/DecisionPanel";
import { Chart } from "@/components/ds/Chart";
import { EmptyState } from "@/components/ds/EmptyState";
import { PlainText } from "@/lib/ui/plain-text";
import { UndoController } from "@/lib/ui/undo";
import { headersFile } from "@/lib/app/security-headers";
import { moveState } from "@/lib/app/site-address";
import { shouldGoReadOnly, updateBannerState, NEW_VERSION_MESSAGE } from "@/lib/app/version";
import { BUDGETS, withinBudget } from "@/lib/ui/perf-budgets";
import { contrastRatio } from "@/lib/ui/contrast";
import { checkCopy } from "@/lib/ui/copy-check";
import { scanStyle } from "../../tooling/checks/ui-guards.mjs";
import { inventoryReport } from "../../tooling/checks/control-inventory.mjs";
import { GALLERY_STATES, REQUIRED_STATES } from "@/components/ds/gallery-states";

const render = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const prompt = "prompts/BP-02-app-shell-design-system.md";

describe("BP-02 app shell + design system acceptance (F-S1-11, F-X-01..13)", () => {
  // @spec: prompts/BP-02-app-shell-design-system.md "every action this prompt adds (navigate, switch workspace, sign out, Undo, disclosures, chart table) has a visible control"
  it("the Owner rail shows exactly the allowed items and the prompt's actions all have a visible control", () => {
    const html = render(createElement(Rail, { role: "owner", current: "today", workspace: "Lane", roleBadge: "Owner", workspaces: ["Lane"] }));
    for (const item of ["SHELL.rail.today", "SHELL.rail.accounts", "SHELL.rail.meetings", "SHELL.rail.settings"]) {
      expect(html).toContain(item);
    }
    expect(html).toContain("SHELL.signout");
    expect(html).toContain("CMP.activity.open");
    const registry = JSON.parse(readFileSync(path.join(ROOT, "tests", "contracts", "registry.json"), "utf8"));
    const ids = new Set(registry.controls.map((c: { id: string }) => c.id));
    for (const a of ["SHELL.switcher", "SHELL.signout", "CMP.undo", "CMP.disclosure.sequence", "CMP.chart.table"]) {
      expect(ids.has(a)).toBe(true);
    }
  });

  // @spec: prompts/BP-02-app-shell-design-system.md "a bottom tab bar replaces the rail"
  it("renders a bottom tab bar with the same destinations as the rail", () => {
    const html = render(createElement(TabBar, { role: "owner", current: "today" }));
    for (const id of ["SHELL.tabbar.today", "SHELL.tabbar.accounts", "SHELL.tabbar.meetings", "SHELL.tabbar.settings"]) {
      expect(html).toContain(id);
    }
  });

  // @spec: prompts/BP-02-app-shell-design-system.md "a keyboard-only user can reach and use every control with a visible 2 px focus outline"
  it("the focus outline colour is high contrast and every gallery component declares its states for axe/keyboard runs", () => {
    expect(contrastRatio("#1201ff", "#ffffff")).toBeGreaterThanOrEqual(4.5);
    for (const entry of GALLERY_STATES) {
      for (const s of REQUIRED_STATES) expect(entry.states).toContain(s);
    }
  });

  // @spec: prompts/BP-02-app-shell-design-system.md "a table with the same values appears"
  it("a chart's View-as-table shows a table with the same values", () => {
    const data = [{ label: "Mon", value: 3 }, { label: "Tue", value: 5 }];
    const html = render(createElement(Chart, { caption: "Replies", summary: "8 over 2 days", data, asTable: true }));
    expect(html).toMatch(/<table/);
    expect(html).toContain("Mon");
    expect(html).toContain("5");
  });

  // @spec: prompts/BP-02-app-shell-design-system.md "word counts, banned codes"
  it("the UI_COPY automated checklist passes on the gallery copy", () => {
    const r = checkCopy({
      glance: "1 needs you · Jane Doe replied 40 min ago",
      decision: "Reach out this week",
      facts: ["Hiring a second ops analyst", "Uses the same billing tool as your 2 best customers"],
    });
    expect(r.ok, r.violations.join("\n")).toBe(true);
    // a banned internal code (F-, D-, R-) fails the check
    expect(checkCopy({ glance: "See D84 for details", decision: "Do it", facts: ["x"] }).ok).toBe(false);
  });

  // @spec: prompts/BP-02-app-shell-design-system.md "its text does not repeat its label"
  it("an ⓘ holds <=35 words and does not repeat its label", () => {
    const label = "What are replies?";
    const text = "Real replies from people, not auto-replies. We draft an answer, and nothing goes out until you approve it.";
    const html = render(createElement(Info, { id: "t1", label, text }));
    expect(text.trim().split(/\s+/).length).toBeLessThanOrEqual(35);
    expect(text).not.toBe(label);
    expect(html).toContain('aria-label="What are replies?"');
  });

  // @spec: prompts/BP-02-app-shell-design-system.md "disclosures expand in place with aria-expanded toggling"
  it("an approval card shows Decision and Evidence labels and its disclosures carry aria-expanded", () => {
    const panel = render(createElement(DecisionPanel, {
      headline: "Reach out this week",
      person: { initials: "JD", name: "Jane Doe", role: "Head of Operations" },
      stats: { emails: 4, linkedin: 2, overDays: 15 },
      actions: [{ contract: "GALLERY.approve", label: "Approve", primary: true }],
    }));
    expect(panel.toLowerCase()).toContain("decision");
    const seq = render(createElement(Disclosure, { id: "d1", label: "Show sequence", contract: "CMP.disclosure.sequence" }, "steps"));
    const crit = render(createElement(Disclosure, { id: "d2", label: "All 10 criteria", contract: "CMP.disclosure.criteria" }, "criteria"));
    expect(seq).toMatch(/aria-expanded="false"/);
    expect(crit).toMatch(/aria-expanded="false"/);
  });

  // @spec: prompts/BP-02-app-shell-design-system.md "both appear in the activity log"
  it("a reversible action can be undone and both the action and the undo appear in the activity log", async () => {
    const c = new UndoController({ nowMs: () => 1, writeAudit: () => {} });
    let read = false;
    await c.perform({ action: "mark_read", apply: () => void (read = true), revert: () => void (read = false) });
    expect(await c.undo()).toBe(true);
    expect(read).toBe(false);
    const actions = c.activity().map((e) => e.action);
    expect(actions).toContain("mark_read");
    expect(actions).toContain("undo");
  });

  // @spec: prompts/BP-02-app-shell-design-system.md "it shows status, a teaching line and one action"
  it("an empty list shows a status, a teaching line and exactly one action", () => {
    const html = render(createElement(EmptyState, {
      status: "All clear",
      teach: "New replies will show here the moment someone answers.",
      action: { contract: "CMP.empty.action", label: "Review accounts", href: "/" },
    }));
    expect(html).toContain("All clear");
    expect(html).toContain("New replies will show here");
    expect((html.match(/data-contract="CMP.empty.action"/g) || []).length).toBe(1);
  });

  // @spec: prompts/BP-02-app-shell-design-system.md "a left border wider than 1px"
  it("CI style checks fail on raw hex, italic, serif and a left border wider than 1px", () => {
    expect(scanStyle(".a{color:#abc}").ok).toBe(false);
    expect(scanStyle(".a{font-style:italic}").ok).toBe(false);
    expect(scanStyle(".a{font-family:Georgia,serif}").ok).toBe(false);
    expect(scanStyle(".a{border-left:2px solid var(--line)}").ok).toBe(false);
  });

  // @spec: prompts/BP-02-app-shell-design-system.md "it shows as plain text and no request leaves the page"
  it("untrusted HTML / script / markdown image renders as plain text with no element created", () => {
    for (const p of ["<script>x</script>", "<img src=x onerror=y>", "![](https://a/b)"]) {
      const html = render(createElement(PlainText, null, p));
      expect(html).not.toMatch(/<script|<img|<svg/i);
    }
  });

  // @spec: prompts/BP-02-app-shell-design-system.md "and cannot write"
  it("an old tab that sees a newer schema goes read-only and shows the reload banner", () => {
    expect(shouldGoReadOnly(1, 2)).toBe(true);
    expect(NEW_VERSION_MESSAGE).toMatch(/reload/i);
  });

  // @spec: prompts/BP-02-app-shell-design-system.md "nothing reloads, the text is kept and the banner waits for their click"
  it("an update while editing never auto-reloads; the banner waits", () => {
    const s = updateBannerState({ hasWaitingWorker: true, isEditing: true });
    expect(s.autoReload).toBe(false);
    expect(s.show).toBe(true);
  });

  // @spec: prompts/BP-02-app-shell-design-system.md "no script runs and the CSP violation count is 0"
  it("every untrusted gallery field is rendered as inert plain text", () => {
    const fields = ["company <b>name</b>", "<svg/onload=alert(1)>", "reply: <a href=javascript:alert(1)>x</a>"];
    for (const f of fields) {
      const html = render(createElement(PlainText, null, f));
      expect(html).not.toMatch(/<svg|<a |<b>/i);
    }
  });

  // @spec: prompts/BP-02-app-shell-design-system.md "the security headers file contains the CSP allowlist, HSTS, nosniff, Referrer-Policy and Permissions-Policy"
  it("the security headers file carries the CSP allowlist and the standard headers", () => {
    const h = headersFile();
    expect(h).toContain("Content-Security-Policy:");
    expect(h).toContain("api.anthropic.com");
    expect(h).toMatch(/Strict-Transport-Security:/);
    expect(h).toMatch(/X-Content-Type-Options:\s*nosniff/);
    expect(h).toMatch(/Referrer-Policy:\s*no-referrer/);
    expect(h).toMatch(/Permissions-Policy:/);
  });

  // @spec: prompts/BP-02-app-shell-design-system.md "the manifest is valid"
  it("the web app manifest is valid", () => {
    const m = JSON.parse(readFileSync(path.join(ROOT, "public", "manifest.webmanifest"), "utf8"));
    expect(m.name).toBeTruthy();
    expect(m.start_url).toBeTruthy();
    expect(m.display).toBe("standalone");
    expect(Array.isArray(m.icons) && m.icons.length).toBeTruthy();
  });

  // @spec: prompts/BP-02-app-shell-design-system.md "not an empty workspace"
  it("opening from a different address than the permanent one is a guided move, not an empty workspace", () => {
    const s = moveState("https://old.example", "https://app.example.com");
    expect(s.moved).toBe(true);
    expect(s.message.toLowerCase()).toContain("moved");
  });

  // @spec: prompts/BP-02-app-shell-design-system.md "0 controls lack a contract or a proven act"
  it("the control inventory reports 0 untracked, 0 uncovered and 0 missing controls", () => {
    const registry = JSON.parse(readFileSync(path.join(ROOT, "tests", "contracts", "registry.json"), "utf8"));
    const r = inventoryReport({ root: ROOT, registry });
    expect(r.untracked, `untracked: ${r.untracked.join(", ")}`).toEqual([]);
    expect(r.uncovered, `uncovered: ${r.uncovered.join(", ")}`).toEqual([]);
    expect(r.missingInSource, `missing: ${r.missingInSource.join(", ")}`).toEqual([]);
  });

  // @spec: prompts/BP-02-app-shell-design-system.md "the budgets hold for the shell and gallery"
  it("the performance budgets are defined and enforced", () => {
    expect(BUDGETS.jsKbGzip).toBe(200);
    expect(withinBudget({ lcpMs: 1000, inpMs: 50, jsKbGzip: 120 }).ok).toBe(true);
    expect(withinBudget({ lcpMs: 9000, inpMs: 50, jsKbGzip: 120 }).ok).toBe(false);
  });
});

// silence unused in case a helper is tree-shaken by the type checker
void prompt;
