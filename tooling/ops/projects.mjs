// BP-09b: the two Cloudflare Pages projects and their free *.pages.dev addresses (D119, D421).
// Direct Upload projects (not Git-connected), so nothing reaches either site except through CI.
// No imports, so the rollback workflow can run without installing dependencies.

/** Pages project per environment. Previews use the staging build settings (BR-6). */
export const PAGES_PROJECTS = Object.freeze({
  staging: "gtm-dashboard-staging",
  production: "gtm-dashboard",
});

/** The staging address. The production address lives in src/lib/env.ts (PRODUCTION_IDENTITY). */
export const STAGING_SITE_ORIGIN = "https://gtm-dashboard-staging.pages.dev";

/** Turn an environment name into its project, or throw a plain error. */
export function projectFor(env) {
  const p = PAGES_PROJECTS[env];
  if (!p) throw new Error(`Unknown environment "${env}": use staging or production.`);
  return p;
}
