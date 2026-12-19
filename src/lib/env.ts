/**
 * Environment isolation (rail BR-6, CC-17, SEC-27, JOB-11).
 *
 * APP_ENV is baked into each build (NEXT_PUBLIC_APP_ENV). At boot the app checks
 * that the environment, the site address and the Google OAuth client id agree:
 * a non-production build may NEVER carry the production site origin or the
 * production OAuth client id, and a production build must carry both. This stops
 * a preview/staging deploy from acting as production (and, with the recipient
 * guard below, from ever emailing a real prospect — JOB-11).
 *
 * The logic is pure and dependency-injected so it is testable in Node without a
 * browser or the Next runtime.
 */
import { z } from "zod";

export const APP_ENVS = ["development", "staging", "production"] as const;
export type AppEnv = (typeof APP_ENVS)[number];

export const envConfigSchema = z.object({
  appEnv: z.enum(APP_ENVS),
  siteOrigin: z.string().url(),
  googleOAuthClientId: z.string().min(1),
});
export type EnvConfig = z.infer<typeof envConfigSchema>;

/**
 * The single production identity. The address starts on a free *.pages.dev
 * (D119); a custom domain is decided before public launch via a guided move.
 * The OAuth client id is a public identifier (not a secret).
 */
export const PRODUCTION_IDENTITY = {
  siteOrigin: "https://gtm-dashboard-df4.pages.dev",
  googleOAuthClientId: "439956786362-3l7knd9odt6077pjcs01rvuhb32j85hs.apps.googleusercontent.com",
} as const;

export class MissingEnvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MissingEnvError";
  }
}

/**
 * Read and validate the public env at boot (CC-17). Fails fast with a named error
 * when a required NEXT_PUBLIC_ variable is missing or malformed, rather than
 * running with an undefined value.
 */
export function readPublicEnv(source: Record<string, string | undefined>): EnvConfig {
  const appEnv = source.NEXT_PUBLIC_APP_ENV;
  const siteOrigin = source.NEXT_PUBLIC_SITE_ORIGIN;
  const googleOAuthClientId = source.NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID;
  const missing: string[] = [];
  if (!appEnv) missing.push("NEXT_PUBLIC_APP_ENV");
  if (!siteOrigin) missing.push("NEXT_PUBLIC_SITE_ORIGIN");
  if (!googleOAuthClientId) missing.push("NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID");
  if (missing.length) throw new MissingEnvError(`missing required env: ${missing.join(", ")}`);
  const parsed = envConfigSchema.safeParse({ appEnv, siteOrigin, googleOAuthClientId });
  if (!parsed.success) throw new MissingEnvError(`invalid env: ${parsed.error.message}`);
  return parsed.data;
}

export class EnvMismatchError extends Error {
  readonly field: string;
  constructor(field: string, message: string) {
    super(message);
    this.name = "EnvMismatchError";
    this.field = field;
  }
}

/**
 * Throw a named EnvMismatchError if the environment, site origin and OAuth client
 * id do not agree. Called at boot; also the subject of the BP-00a acceptance test
 * "boot with a production key in preview fails".
 */
export function assertEnvConsistency(
  cfgInput: EnvConfig,
  prod: typeof PRODUCTION_IDENTITY = PRODUCTION_IDENTITY,
): void {
  const cfg = envConfigSchema.parse(cfgInput);
  if (cfg.appEnv === "production") {
    if (cfg.siteOrigin !== prod.siteOrigin) {
      throw new EnvMismatchError(
        "siteOrigin",
        `production build must run at ${prod.siteOrigin}, not ${cfg.siteOrigin}`,
      );
    }
    if (cfg.googleOAuthClientId !== prod.googleOAuthClientId) {
      throw new EnvMismatchError(
        "googleOAuthClientId",
        "production build must use the production Google OAuth client id",
      );
    }
    return;
  }
  // Non-production builds must not carry any production identifier.
  if (cfg.siteOrigin === prod.siteOrigin) {
    throw new EnvMismatchError(
      "siteOrigin",
      `${cfg.appEnv} build must not run at the production address ${prod.siteOrigin}`,
    );
  }
  if (cfg.googleOAuthClientId === prod.googleOAuthClientId) {
    throw new EnvMismatchError(
      "googleOAuthClientId",
      `${cfg.appEnv} build must not use the production Google OAuth client id`,
    );
  }
}
