// BP-09b post-deploy smoke (JOB-43 re-test, SEC-50). With no server, the deploy's own watchdog
// is this check: the live page and status.json must be served with every security header, or
// the deploy job turns red at once (never continue-on-error). With an expected version it also
// confirms the site now serves this build (build-info.json).
// CLI: node tooling/ops/smoke.mjs --url <site> --env staging|production [--version <v>]
//      [--tries 6] [--summary <file>]
import { appendFileSync } from "node:fs";
import { checkDeployedHeaders } from "./check-headers.mjs";

function headerMap(res) {
  const h = {};
  res.headers.forEach((value, key) => {
    h[key.toLowerCase()] = value;
  });
  return h;
}

/** One smoke pass. `fetch` is injected (tests pass a fake; the CLI passes the real one). */
export async function smokeCheck({ siteUrl, env, fetch, expectVersion }) {
  const base = String(siteUrl).replace(/\/+$/, "");
  const get = (p) => fetch(`${base}${p}`, { cache: "no-store", redirect: "follow" });
  const fail = (line, violations = []) => ({ ok: false, line, violations });
  try {
    const page = await get("/");
    if (page.status !== 200) return fail(`The site ${base} answered ${page.status} instead of the app page.`);

    const st = await get("/status.json");
    if (st.status !== 200) {
      return fail(`The site ${base} serves no status.json (${st.status}): every send session would refuse to start.`);
    }
    let status;
    try {
      status = JSON.parse(await st.text());
    } catch {
      return fail(`The site's status.json is not valid JSON: every send session would refuse to start.`);
    }
    if (!status || (status.sending !== "on" && status.sending !== "off") || typeof status.message !== "string") {
      return fail(`The site's status.json has no valid "sending" (on/off) and "message": every send session would refuse to start.`);
    }

    const hdr = checkDeployedHeaders(headerMap(page), { env });
    // BP-29 (D625): a self-hoster's local check over plain http on localhost; browsers ignore
    // HSTS there, so only that one header is not expected. Every other header still is.
    if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) {
      hdr.violations = hdr.violations.filter((v) => !v.startsWith("strict-transport-security"));
      hdr.ok = hdr.violations.length === 0;
    }
    if (!hdr.ok) return fail(`The site ${base} is missing security headers: ${hdr.violations.join("; ")}.`, hdr.violations);

    if (expectVersion) {
      const bi = await get("/build-info.json");
      let served = null;
      try {
        served = bi.status === 200 ? JSON.parse(await bi.text()).version : null;
      } catch {
        served = null;
      }
      // The built site records the full commit sha; the deploy may pass its short form (or the
      // other way round), so one being the start of the other is the same build (D429).
      // Prefix matching only between real shas (7+ hex characters), so an empty or short
      // recorded version can never pass as the new build (D194).
      const sha = (v) => typeof v === "string" && /^[0-9a-f]{7,40}$/.test(v);
      const same =
        served !== null &&
        (served === expectVersion ||
          (sha(served) && sha(expectVersion) && (served.startsWith(expectVersion) || expectVersion.startsWith(served))));
      if (!same) {
        return fail(`The site serves version ${served ?? "unknown"}, not the new ${expectVersion}.`);
      }
    }
    return { ok: true, line: `${base} is up: page, status.json (sending ${status.sending}) and security headers all served.`, violations: [] };
  } catch (e) {
    return fail(`The site ${base} could not be reached (${e?.message ?? e}).`);
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const opt = (name, dflt) => {
    const i = args.indexOf(`--${name}`);
    return i === -1 ? dflt : args[i + 1];
  };
  const siteUrl = opt("url");
  const env = opt("env");
  if (!siteUrl || !env) {
    console.error("usage: smoke.mjs --url <site> --env staging|production [--version <v>]");
    process.exit(2);
  }
  const tries = Number(opt("tries", "6"));
  const summary = opt("summary", process.env.GITHUB_STEP_SUMMARY);
  let r;
  for (let i = 1; i <= tries; i++) {
    r = await smokeCheck({ siteUrl, env, fetch: globalThis.fetch, expectVersion: opt("version") });
    if (r.ok) break;
    if (i < tries) {
      console.log(`smoke try ${i}/${tries}: ${r.line} (retrying in 10 s; a new deploy can take a moment to serve)`);
      await new Promise((res) => setTimeout(res, 10_000));
    }
  }
  if (summary) appendFileSync(summary, `**Smoke (${env}):** ${r.ok ? "passed" : "FAILED"}. ${r.line}\n\n`);
  if (!r.ok) {
    console.error(`::error title=Smoke ${env}::${r.line}`);
    process.exit(1);
  }
  console.log(r.line);
}
