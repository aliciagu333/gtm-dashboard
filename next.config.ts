import type { NextConfig } from "next";

/**
 * Browser-first, $0 architecture (D118, docs/spec/FOUNDATION_ZERO_COST.md):
 * the product is a STATIC export — files only, no server of ours. `output: "export"`
 * makes `next build` emit `out/` with no server routes or server actions. The
 * site-check rail (tooling/checks/site.mjs) fails the build if a server route,
 * server action, an off-allowlist network host, or an API-key-shaped string ever
 * reaches the built site.
 */
const nextConfig: NextConfig = {
  output: "export",
  reactStrictMode: true,
  // Emit each route as <route>/index.html so a plain static file server (and the e2e
  // serve-out) resolves /data to out/data/index.html rather than a payload directory.
  trailingSlash: true,
  // Static export cannot run the image optimizer (no server).
  images: { unoptimized: true },
  // D463: the app build typechecks the app (src) only; tests are typechecked by the verify ladder,
  // which leaves out needsProvider tests whose provider prompt is not merged yet (D202).
  typescript: { tsconfigPath: "tsconfig.app.json" },
};

export default nextConfig;
