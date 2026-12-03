// Static UI guards behind several BP-02 bug rows. Each returns { ok, violations } and
// operates on a source/HTML/CSS string so it can scan a planted fixture or a real file.
import { result } from "./_util.mjs";

// ---- style (UI style lints: no raw hex, italic, serif, left border > 1px) -----------
const HEX = /#[0-9a-fA-F]{3,8}\b/;
const SERIF = /(?<!-)\bserif\b/i;
const NAMED_SERIF = /\b(georgia|times(\s+new\s+roman)?|garamond|baskerville|cambria|palatino)\b/i;

export function scanStyle(css) {
  const v = [];
  if (HEX.test(css)) v.push("raw hex colour (use a tokens.css var())");
  if (/font-style\s*:\s*(italic|oblique)/i.test(css) || /\bitalic\b/i.test(css)) v.push("italic/oblique type");
  if (SERIF.test(css) || NAMED_SERIF.test(css)) v.push("serif font family");
  for (const m of css.matchAll(/border-left(?:-width)?\s*:\s*([^;}]*)/gi)) {
    const val = m[1];
    const px = /(\d+(?:\.\d+)?)px/.exec(val);
    if ((px && Number(px[1]) > 1) || /\b(thick|medium)\b/i.test(val)) v.push(`left border wider than 1px ("${val.trim()}")`);
  }
  return result(v);
}

// ---- unwired controls (UI-38) -------------------------------------------------------
export function scanUnwired(src) {
  const v = [];
  if (/\bhref\s*=\s*(?:["'`]\s*#|\{\s*["'`]#)/.test(src)) v.push('href="#" (unwired link)');
  if (/onClick\s*=\s*\{\s*\(\s*\)\s*=>\s*\{\s*\}\s*\}/.test(src)) v.push("empty onClick handler");
  if (/onClick\s*=\s*\{[^}]*console\.(log|info|debug)/.test(src)) v.push("console.* onClick handler");
  return result(v);
}

// ---- nondeterministic render values (UI-36) -----------------------------------------
export function scanRenderNondeterminism(src) {
  const v = [];
  if (/\bMath\.random\s*\(/.test(src)) v.push("Math.random() in render");
  if (/\bDate\.now\s*\(/.test(src)) v.push("Date.now() in render (use the clock module)");
  if (/\bnew\s+Date\b/.test(src)) v.push("new Date() in render (use the clock module)");
  if (/\blocalStorage\s*\./.test(src) || /\bsessionStorage\s*\./.test(src)) v.push("web storage read during render");
  if (/\btypeof\s+window\b/.test(src)) v.push("typeof window branch in render");
  return result(v);
}

// ---- suppressHydrationWarning scope (UI-37) -----------------------------------------
export function scanHydrationSuppress(src) {
  const v = [];
  for (const m of src.matchAll(/<([a-zA-Z][\w-]*)\b[^>]*?suppressHydrationWarning/g)) {
    const tag = m[1].toLowerCase();
    if (tag !== "html" && tag !== "body") v.push(`suppressHydrationWarning on <${tag}> (only html/body)`);
  }
  return result(v);
}

// ---- dynamic env access (UI-22) -----------------------------------------------------
export function scanDynamicEnv(src) {
  const v = [];
  if (/process\.env\s*\[/.test(src)) v.push("dynamic process.env[...] access");
  return result(v);
}

// ---- Next 16 async dynamic APIs (UI-31) ---------------------------------------------
export function scanNext16(src) {
  const v = [];
  for (const m of src.matchAll(/\b(cookies|headers|draftMode)\s*\(\s*\)/g)) {
    const before = src.slice(Math.max(0, m.index - 6), m.index);
    if (!/await\s$/.test(before)) v.push(`sync ${m[1]}() (await it in Next 16)`);
  }
  if (/\bparams\s*\.\w/.test(src)) v.push("direct params.x access (params is async in Next 16)");
  return result(v);
}

// ---- invalid interactive nesting (UI-34) --------------------------------------------
export function scanNestedInteractive(html) {
  const v = [];
  for (const kind of ["button", "a"]) {
    let depth = 0;
    const re = new RegExp(`</?${kind}\\b`, "gi");
    for (const m of html.matchAll(re)) {
      const closing = html[m.index + 1] === "/";
      if (closing) depth = Math.max(0, depth - 1);
      else {
        if (depth > 0) v.push(`<${kind}> nested inside <${kind}>`);
        depth++;
      }
    }
  }
  return result(v);
}

// ---- brittle e2e locators (UI-81) ---------------------------------------------------
export function scanBrittleLocators(src) {
  const v = [];
  if (/\bwaitForTimeout\s*\(/.test(src)) v.push("page.waitForTimeout (use web-first assertions)");
  if (/\.locator\(\s*["'`]\.[\w-]/.test(src)) v.push("CSS-class locator (use getByRole / data-contract)");
  if (/\bpage\.\$\(/.test(src)) v.push("page.$ query (use locators)");
  return result(v);
}
