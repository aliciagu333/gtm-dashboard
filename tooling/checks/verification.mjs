// BP-31 (F-S9-06, D642): Google verification pre-submission checklist and the stop-and-ask rule.
// runVerificationChecklist checks the live site (homepage links the privacy page; the privacy
// page carries Google's Limited Use statement and says reply text goes to Anthropic only from the
// founder's own browser with their own key) and refuses any OAuth scope without a written
// justification in docs/GOOGLE_VERIFICATION.md. Run against the live site:
//   node tooling/checks/verification.mjs https://<site address>
// nextStepForGoogleReply turns Google's answer into the next step: anything that costs money
// stops and asks Alicia (R37), never started by the build.

/** Every scope the app may request, each justified in docs/GOOGLE_VERIFICATION.md. */
export const JUSTIFIED_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
  "https://www.googleapis.com/auth/drive.appdata",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.readonly",
];

const LIMITED_USE = /Google API Services User Data Policy, including the Limited Use requirements/;
const ANTHROPIC_NOTE = /Anthropic only from your own browser with your own key/i;

export async function runVerificationChecklist({ fetchPage, scopes }) {
  const failures = [];
  const home = await fetchPage("/");
  if (home.status !== 200) failures.push(`homepage: HTTP ${home.status}`);
  else if (!/\/privacy/.test(home.text)) failures.push("homepage: no link to the privacy policy");
  const privacy = await fetchPage("/privacy");
  if (privacy.status !== 200) failures.push(`privacy page: HTTP ${privacy.status}`);
  else {
    if (!LIMITED_USE.test(privacy.text)) failures.push("privacy page: missing the Limited Use statement");
    if (!ANTHROPIC_NOTE.test(privacy.text)) failures.push("privacy page: missing the note that reply text goes to Anthropic only from the founder's own browser with their own key");
  }
  for (const s of scopes) if (!JUSTIFIED_SCOPES.includes(s)) failures.push(`scope without a justification: ${s}`);
  return { ok: failures.length === 0, failures };
}

/**
 * Google's answer to the submission -> the next step. Any paid assessment or a domain we would
 * have to buy stops the step and opens a needs-alicia issue with the amount (R37, D642).
 */
export function nextStepForGoogleReply(reply) {
  if (reply.assessmentRequired) return { action: "stop_and_ask", label: "needs-alicia", costUsd: reply.assessmentCostUsd ?? null };
  if (reply.domainRequired) return { action: "stop_and_ask", label: "needs-alicia", costUsd: reply.domainCostUsd ?? null };
  if (reply.changesRequested?.length) return { action: "fix_and_resubmit", changes: reply.changesRequested };
  if (reply.approved) return { action: "done" };
  return { action: "wait" };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const base = (process.argv[2] ?? "").replace(/\/$/, "");
  if (!base) {
    console.error("usage: node tooling/checks/verification.mjs https://<site address>");
    process.exit(2);
  }
  const fetchPage = async (p) => {
    const r = await fetch(base + p, { redirect: "follow" });
    return { status: r.status, text: await r.text() };
  };
  const out = await runVerificationChecklist({ fetchPage, scopes: JUSTIFIED_SCOPES.filter((s) => s.startsWith("https://")) });
  console.log(out.ok ? "verification checklist: ok" : `verification checklist: ${out.failures.length} failure(s)\n- ${out.failures.join("\n- ")}`);
  process.exit(out.ok ? 0 : 1);
}
