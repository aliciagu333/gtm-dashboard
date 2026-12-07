// BP-09b (EM-20, EM-24, D420): the Google limits check on the production deploy.
// Nothing counts founders (no server, no analytics, D118) and nothing can read Google's consent
// screen, so Alicia types three fields into public/status.json from the Google Cloud console:
//   google_consent_status  "in_production" (anything else: sign-ins end after 7 days)  -> fail
//   google_users           the user count; 90+ while unverified nears the 100 cap       -> warn
//   google_verification    "verified" lifts the cap
// The line goes to the deploy job summary, the internal status line. No page shows it.
// CLI: node tooling/ops/google-status.mjs [public/status.json] [--summary <file>]
import { appendFileSync, readFileSync } from "node:fs";

const CAP = 100;
const WARN_AT = 90;
const RANK = { ok: 0, warn: 1, fail: 2 };

/** status.json (already parsed) -> { level: "ok" | "warn" | "fail", line }. */
export function googleStatusCheck(status) {
  const s = status && typeof status === "object" ? status : {};
  const parts = [];
  let level = "ok";
  const raise = (l) => {
    if (RANK[l] > RANK[level]) level = l;
  };

  const consent = String(s.google_consent_status ?? "").trim().toLowerCase();
  if (consent !== "in_production") {
    raise("fail");
    const was = consent ? `"${s.google_consent_status}"` : "not recorded";
    parts.push(
      `Google sign-in screen is ${was}, not "In production": every founder's Google access would end after 7 days. ` +
        `Set the consent screen to In production in the Google Cloud console, then set google_consent_status to in_production in public/status.json.`,
    );
  }

  const verified = String(s.google_verification ?? "").trim().toLowerCase() === "verified";
  const users = s.google_users;
  if (typeof users !== "number" || !Number.isFinite(users) || users < 0) {
    raise("warn");
    parts.push(
      `The founder count is missing from status.json (google_users), so the ${CAP}-founder limit cannot be watched. ` +
        `Type the user count from the Google Cloud console into public/status.json.`,
    );
  } else if (verified) {
    parts.push(`${users} founders signed in with Google (app verified: no ${CAP}-founder limit).`);
  } else if (users >= CAP) {
    raise("warn");
    parts.push(
      `${users} of ${CAP} founders: the unverified Google app is full and new founders cannot sign in. Finish Google verification now.`,
    );
  } else if (users >= WARN_AT) {
    raise("warn");
    parts.push(
      `${users} of ${CAP} founders have signed in with Google; the unverified app stops at ${CAP}. Start Google verification now.`,
    );
  } else {
    parts.push(`${users} of ${CAP} founders have signed in with Google (unverified app, limit ${CAP}).`);
  }
  return { level, line: parts.join(" ") };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const sumAt = args.indexOf("--summary");
  const summary = sumAt === -1 ? process.env.GITHUB_STEP_SUMMARY : args[sumAt + 1];
  const file = args.find((a, i) => !a.startsWith("--") && i !== sumAt + 1) ?? "public/status.json";
  let r;
  try {
    r = googleStatusCheck(JSON.parse(readFileSync(file, "utf8")));
  } catch (e) {
    r = { level: "fail", line: `${file} could not be read as JSON (${e?.message ?? e}); fix it before deploying production.` };
  }
  const label = { ok: "OK", warn: "Warning", fail: "Stopped" }[r.level];
  const out = `**Google limits (internal status line): ${label}.** ${r.line}`;
  if (summary) appendFileSync(summary, `${out}\n\n`);
  if (r.level === "warn") console.log(`::warning title=Google limits::${r.line}`);
  if (r.level === "fail") {
    console.error(`::error title=Google limits::${r.line}`);
    process.exit(1);
  }
  console.log(out);
}
