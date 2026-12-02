/**
 * Seed guard (CC-32). Seed/test data may only ever run against a local, in-memory
 * or explicitly-local target — never a production address.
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
