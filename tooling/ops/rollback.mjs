// BP-09b one-step rollback (SEC-51, DB-101). A Cloudflare Pages rollback only switches which
// earlier deployment serves the site: static files, nothing else. Founders' data (and their
// opt-out list) stays in their own browser; an older build that meets a newer database goes
// read-only (src/lib/app/version.ts), and open apps see the update banner (UI-94).
// No build, no upload. The Pages API is injected: tests use a fake; the CLI uses the real one.
// CLI (rollback.yml or a terminal): CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=...
//   node tooling/ops/rollback.mjs --env production [--to <deployment id>]
import { appendFileSync } from "node:fs";
import { projectFor } from "./projects.mjs";

const time = (d) => Date.parse(d.created_on) || 0;

/**
 * Roll `project` back to the newest successful production deployment older than the one
 * serving now (or to `to`, if given and it is such a deployment). Throws a plain error when
 * there is nothing to roll back to.
 */
export async function rollback({ project, api, to }) {
  const all = await api.listDeployments(project);
  const prod = all.filter((d) => d.environment === "production").sort((a, b) => time(b) - time(a));
  if (prod.length === 0) throw new Error(`${project} has no production deployments: nothing to roll back.`);
  const current = prod.find((d) => d.is_current) ?? prod[0];
  const good = (d) => d.id !== current.id && d.latest_stage?.status === "success";
  let target;
  if (to) {
    target = prod.find((d) => d.id === to);
    if (!target || !good(target)) {
      throw new Error(`Deployment ${to} is not an earlier successful production build of ${project}: nothing rolled back.`);
    }
  } else {
    target = prod.filter((d) => time(d) <= time(current)).find(good);
  }
  if (!target) {
    throw new Error(`There is no earlier good production build of ${project}: nothing to roll back. The current build keeps serving.`);
  }
  await api.rollbackTo(project, target.id);
  return { project, rolledBackFrom: current.id, rolledBackTo: target.id, createdOn: target.created_on };
}

/** The real Cloudflare Pages API (list deployments, roll back). Used only by the CLI. */
export function cloudflarePagesApi({ token, accountId, fetch = globalThis.fetch }) {
  const base = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/pages/projects`;
  const call = async (url, init = {}) => {
    const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.success === false) {
      const why = (body.errors ?? []).map((e) => e.message).join("; ") || `HTTP ${res.status}`;
      throw new Error(`Cloudflare answered: ${why}`);
    }
    return body.result;
  };
  return {
    async listDeployments(project) {
      const p = encodeURIComponent(project);
      const info = await call(`${base}/${p}`);
      const currentId = info?.canonical_deployment?.id ?? null;
      const list = await call(`${base}/${p}/deployments?env=production&per_page=25`);
      return (list ?? []).map((d) => ({ ...d, is_current: d.id === currentId }));
    },
    async rollbackTo(project, id) {
      return call(`${base}/${encodeURIComponent(project)}/deployments/${encodeURIComponent(id)}/rollback`, { method: "POST" });
    },
  };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const opt = (name) => {
    const i = args.indexOf(`--${name}`);
    return i === -1 ? undefined : args[i + 1];
  };
  const summary = process.env.GITHUB_STEP_SUMMARY;
  const token = process.env.CLOUDFLARE_API_TOKEN ?? "";
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID ?? "";
  try {
    const project = projectFor(opt("env") ?? "production");
    if (!token || !accountId) throw new Error("The Cloudflare secrets are not set yet (needs-alicia #19): nothing to roll back.");
    const to = opt("to") || undefined;
    const r = await rollback({ project, api: cloudflarePagesApi({ token, accountId }), to });
    const line = `Rolled ${project} back from deployment ${r.rolledBackFrom} to ${r.rolledBackTo} (built ${r.createdOn}). The next green merge to main deploys forward again.`;
    if (summary) appendFileSync(summary, `**Rollback:** ${line}\n\n`);
    console.log(line);
  } catch (e) {
    const line = e?.message ?? String(e);
    if (summary) appendFileSync(summary, `**Rollback failed:** ${line}\n\n`);
    console.error(`::error title=Rollback::${line}`);
    process.exit(1);
  }
}
