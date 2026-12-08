// BP-14 SEC-37: the optional LinkedIn paste extension asks for no more than LINKEDIN_HELPER lists:
// MV3, permissions exactly within activeTab, scripting and storage, no host or optional
// permissions, no web-accessible resources, no content scripts, no <all_urls>, and the one
// externally_connectable key holding only exact https app origins (or localhost for tests),
// never a wildcard host, extension ids or LinkedIn. `key` is the public key that fixes the
// unpacked extension's id, so the app knows where to hand messages over (D496).
import path from "node:path";
import { readFileSync } from "node:fs";
import { result } from "./_util.mjs";

const ALLOWED_PERMISSIONS = new Set(["activeTab", "scripting", "storage"]);
const ALLOWED_KEYS = new Set(["manifest_version", "name", "version", "description", "permissions", "background", "action", "commands", "icons", "externally_connectable", "minimum_chrome_version", "short_name", "key"]);
const BANNED_KEYS = ["host_permissions", "optional_permissions", "optional_host_permissions", "web_accessible_resources", "content_scripts", "content_security_policy", "externally_connectable_ids"];
const ORIGIN_MATCH = /^(https:\/\/[a-z0-9.-]+|http:\/\/localhost:\d+)\/\*$/;

export function checkExtensionManifest(m) {
  const v = [];
  if (!m || typeof m !== "object") return result(["manifest is not an object"]);
  if (m.manifest_version !== 3) v.push("manifest_version must be 3");
  for (const k of BANNED_KEYS) if (k in m) v.push(`${k} is not allowed`);
  for (const k of Object.keys(m)) if (!ALLOWED_KEYS.has(k)) v.push(`unexpected manifest key ${k}`);
  const perms = Array.isArray(m.permissions) ? m.permissions : [];
  for (const p of perms) if (!ALLOWED_PERMISSIONS.has(p)) v.push(`permission ${p} is not allowed`);
  if (JSON.stringify(m).includes("<all_urls>")) v.push("<all_urls> is not allowed");
  const ec = m.externally_connectable;
  if (ec !== undefined) {
    const keys = ec && typeof ec === "object" ? Object.keys(ec) : [];
    if (keys.length !== 1 || keys[0] !== "matches") v.push("externally_connectable may hold only matches");
    const matches = ec && Array.isArray(ec.matches) ? ec.matches : [];
    if (matches.length === 0) v.push("externally_connectable.matches is empty");
    for (const x of matches) {
      if (typeof x !== "string" || !ORIGIN_MATCH.test(x)) v.push(`externally_connectable match ${x} is not one exact app origin`);
      else if (/linkedin|lnkd|licdn/i.test(x)) v.push(`externally_connectable match ${x} names LinkedIn`);
    }
  }
  return result(v);
}

if (import.meta.main) {
  const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const r = checkExtensionManifest(JSON.parse(readFileSync(path.join(root, "extension", "manifest.json"), "utf8")));
  if (!r.ok) {
    for (const x of r.violations) console.error(x);
    process.exit(1);
  }
  console.log("ok: extension manifest asks only for activeTab, scripting and storage (SEC-37)");
}
