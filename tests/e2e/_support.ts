import { type Page } from "@playwright/test";

// The app uses REAL Google sign-in on localhost; it only routes through the in-browser fakes
// when Playwright has set window.__GTM_E2E__ before load (never set in normal use), so the
// step-2 human sign-in check stays real while e2e stays deterministic and offline.
export interface E2EConfig {
  signin?: "success" | "popup_blocked" | "admin_block" | "partial_scopes";
  email?: string;
  name?: string;
  autoSignedIn?: boolean;
  driveQuota?: boolean;
  forceMove?: boolean;
  seedQuestion?: boolean;
  /** Show the test-only bulk-run estimate panel for the BULK.estimate.* e2e (BP-05b adds the real button). */
  seedBulk?: boolean;
}

export interface CleanPage {
  errors: string[];
}

export async function gotoApp(page: Page, path: string, cfg: E2EConfig = {}): Promise<CleanPage> {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
    else if (m.type() === "warning" && /hydrat|Warning:/i.test(m.text())) errors.push(`hydration: ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("requestfailed", (r) => {
    const u = r.url();
    if (u.startsWith("http://localhost")) errors.push(`requestfailed: ${u}`);
  });
  await page.addInitScript((c) => {
    (window as unknown as { __GTM_E2E__: unknown }).__GTM_E2E__ = c;
  }, cfg as unknown as Record<string, unknown>);
  await page.goto(path);
  await page.waitForSelector("body[data-hydrated='true']", { timeout: 15000 }).catch(() => {});
  return { errors };
}
