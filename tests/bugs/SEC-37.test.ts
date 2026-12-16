// SEC-37 (BP-14): the MV3 extension asks for no more than LINKEDIN_HELPER lists. A CI check
// (tooling/checks/extension-manifest.mjs) holds permissions to activeTab, scripting and storage,
// allows exactly one externally_connectable key limited to the app's origin, and fails on
// `<all_urls>`, host permissions, web-accessible resources or content scripts.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../support/helpers";
import { checkExtensionManifest } from "../../tooling/checks/extension-manifest.mjs";

const good = {
  manifest_version: 3,
  name: "GTM paste helper",
  version: "1.0.0",
  permissions: ["activeTab", "scripting", "storage"],
  background: { service_worker: "background.js", type: "module" },
  action: { default_title: "Paste approved message" },
  externally_connectable: { matches: ["https://gtm-dashboard.pages.dev/*"] },
};

describe("SEC-37 extension permissions", () => {
  it("the real manifest passes the check", () => {
    const real = JSON.parse(readFileSync(path.join(ROOT, "extension", "manifest.json"), "utf8"));
    const r = checkExtensionManifest(real);
    expect(r.violations).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it("a minimal good manifest passes; each widening fails", () => {
    expect(checkExtensionManifest(good).ok).toBe(true);
    const bad: Record<string, unknown> = {
      all_urls: { ...good, permissions: [...good.permissions, "<all_urls>"] },
      tabs: { ...good, permissions: [...good.permissions, "tabs"] },
      host: { ...good, host_permissions: ["https://www.linkedin.com/*"] },
      optional_host: { ...good, optional_host_permissions: ["*://*/*"] },
      war: { ...good, web_accessible_resources: [{ resources: ["x.png"], matches: ["<all_urls>"] }] },
      content: { ...good, content_scripts: [{ matches: ["https://www.linkedin.com/*"], js: ["c.js"] }] },
      ec_wild: { ...good, externally_connectable: { matches: ["https://*/*"] } },
      ec_ids: { ...good, externally_connectable: { matches: good.externally_connectable.matches, ids: ["*"] } },
      ec_linkedin: { ...good, externally_connectable: { matches: ["https://www.linkedin.com/*"] } },
      mv2: { ...good, manifest_version: 2 },
    };
    for (const [name, m] of Object.entries(bad)) {
      expect({ name, ok: checkExtensionManifest(m).ok }).toEqual({ name, ok: false });
    }
  });
});
