// Tiny static server for the exported `out/` directory (used by Playwright's
// webServer). No dependency, no framework — just files, like production.
// It also sends the security headers from out/_headers, the ones Cloudflare Pages sends live,
// so the e2e run meets the real Content-Security-Policy. Without them a CSP that blocks the
// app's own inline scripts passed every local test and only broke on the deployed site (D189).
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

const port = Number(process.argv[2] || 4319);
const root = path.resolve(process.cwd(), "out");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

/** The `/*` headers of out/_headers, as a plain object (empty when the file is missing). */
function siteHeaders() {
  const file = path.join(root, "_headers");
  if (!existsSync(file)) return {};
  const out = {};
  let inAll = false;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (/^\S/.test(line)) {
      inAll = line.trim() === "/*";
      continue;
    }
    const m = line.match(/^\s+([A-Za-z0-9-]+):\s*(.*)$/);
    // HSTS is for https only; sending it over http would be ignored anyway.
    if (m && inAll && m[1].toLowerCase() !== "strict-transport-security") out[m[1]] = m[2].trim();
  }
  return out;
}

const SITE_HEADERS = siteHeaders();

async function resolveFile(urlPath) {
  const clean = decodeURIComponent(urlPath.split("?")[0]);
  let p = path.join(root, clean);
  if (!p.startsWith(root)) return null;
  try {
    const s = await stat(p);
    if (s.isDirectory()) p = path.join(p, "index.html");
  } catch {
    if (!path.extname(p)) p = `${p}.html`;
  }
  return p;
}

createServer(async (req, res) => {
  const file = await resolveFile(req.url || "/");
  if (!file) {
    res.writeHead(400).end("bad request");
    return;
  }
  try {
    const body = await readFile(file);
    // Hashed build assets are immutable, as production static hosts serve them; a page that is
    // left right after it loads then reads the storage engine from the cache (D352).
    const immutable = (req.url || "").startsWith("/_next/static/");
    res.writeHead(200, {
      ...SITE_HEADERS,
      "content-type": TYPES[path.extname(file)] || "application/octet-stream",
      ...(immutable ? { "cache-control": "public, max-age=31536000, immutable" } : {}),
    });
    res.end(body);
  } catch {
    try {
      const notFound = await readFile(path.join(root, "404.html"));
      res.writeHead(404, { ...SITE_HEADERS, "content-type": "text/html; charset=utf-8" }).end(notFound);
    } catch {
      res.writeHead(404).end("not found");
    }
  }
}).listen(port, () => console.log(`serving out/ on http://localhost:${port}`));
