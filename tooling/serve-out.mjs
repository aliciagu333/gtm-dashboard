// Tiny static server for the exported `out/` directory (used by Playwright's
// webServer). No dependency, no framework — just files, like production.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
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
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
    res.end(body);
  } catch {
    try {
      const notFound = await readFile(path.join(root, "404.html"));
      res.writeHead(404, { "content-type": "text/html; charset=utf-8" }).end(notFound);
    } catch {
      res.writeHead(404).end("not found");
    }
  }
}).listen(port, () => console.log(`serving out/ on http://localhost:${port}`));
