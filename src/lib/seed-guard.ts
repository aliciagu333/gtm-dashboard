/**
 * Seed guard (CC-32). Seed/test data may only ever run against a local, in-memory
 * or explicitly-local target — never a production address.
 *
 * DB-75 (BP-09b): with no server database, this is what keeps seed and sample data out of
 * real use. The staging site (gtm-dashboard-staging.pages.dev) and the production site
 * (gtm-dashboard-df4.pages.dev) are not local, so seeding refuses both; seed addresses are
 * reserved test domains, which the send guard refuses on every deployed site.
 */
export class SeedEnvError extends Error {
  constructor(target: string) {
    super(`refusing to seed a non-local target: ${target}`);
    this.name = "SeedEnvError";
  }
}

export function assertSeedEnvLocal(target: string): void {
  const local =
    target.startsWith("memory://") ||
    target.startsWith("file:") ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(target);
  if (!local) throw new SeedEnvError(target);
}
