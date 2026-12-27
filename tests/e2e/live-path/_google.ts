import type { BrowserContext, Page, Route } from "@playwright/test";
import { FakeGmail } from "../../../src/fakes/gmail";

/**
 * The live path (D272): the site exactly as a founder gets it, with no window.__GTM_E2E__ switch.
 * Google is replaced at the network, so the app's own sign-in, Drive and Gmail code runs. Every
 * other e2e starts already signed in with a token in memory, which the live site never has after
 * a page load; that hid every "it didn't save" bug found on 2026-12-27.
 *
 * One GoogleCloud can serve several browser contexts: that is one founder on two devices.
 */
export interface DriveFile {
  id: string;
  name: string;
  appProperties?: Record<string, string>;
  bytes: Buffer;
}

const GIS = `(() => {
  const state = (window.__fakeGis = window.__fakeGis || { requests: 0 });
  window.google = { accounts: { oauth2: {
    initTokenClient: (cfg) => ({
      requestAccessToken: () => {
        state.requests += 1;
        setTimeout(() => cfg.callback({ access_token: "ya29.fake-" + Date.now(), token_type: "Bearer", expires_in: 3599, scope: cfg.scope }), 20);
      },
    }),
    revoke: (_t, done) => done && done(),
    hasGrantedAllScopes: () => true,
  } } };
})();`;

export class GoogleCloud {
  readonly drive = new Map<string, DriveFile>();
  readonly gmail: FakeGmail;
  driveDown = false;
  private n = 0;

  constructor(readonly email = "founder@acme.example") {
    this.gmail = new FakeGmail({ address: email });
  }

  backups(): DriveFile[] {
    return [...this.drive.values()].filter((f) => f.appProperties?.gtmBackupId);
  }

  async install(context: BrowserContext): Promise<void> {
    await context.route("https://accounts.google.com/gsi/client", (r) => r.fulfill({ contentType: "text/javascript", body: GIS }));
    await context.route("https://www.googleapis.com/**", (r) => this.handle(r));
    await context.route("https://dns.google/**", (r) => this.json(r, 200, { Status: 3, Answer: [] }));
  }

  private json(r: Route, status: number, body: unknown): Promise<void> {
    return r.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
  }

  private async handle(r: Route): Promise<void> {
    const req = r.request();
    const url = new URL(req.url());
    const method = req.method();
    if (method === "OPTIONS") {
      return r.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    }
    if (!(req.headers()["authorization"] ?? "").startsWith("Bearer ya29.fake-")) return this.json(r, 401, { error: { code: 401 } });
    if (url.pathname === "/oauth2/v3/userinfo") return this.json(r, 200, { email: this.email, email_verified: true, name: "Alex Founder" });
    if (url.pathname.startsWith("/gmail/v1/users/me/")) {
      const out = await this.gmail.transport()({
        method: method as "GET" | "POST",
        path: url.pathname.slice("/gmail/v1/users/me/".length),
        query: Object.fromEntries(url.searchParams),
        body: req.postData() ? req.postDataJSON() : undefined,
        accessToken: "fake",
      });
      return this.json(r, out.status, out.body);
    }
    if (this.driveDown) return this.json(r, 503, { error: { code: 503 } });
    return this.handleDrive(r, url, method);
  }

  private handleDrive(r: Route, url: URL, method: string): Promise<void> {
    const id = url.pathname.split("/files/")[1];
    const body = r.request().postDataBuffer() ?? Buffer.alloc(0);
    if (method === "POST") {
      const { meta, bytes } = parseMultipart(body);
      const f: DriveFile = { id: `file-${++this.n}`, name: String(meta.name), appProperties: meta.appProperties as Record<string, string> | undefined, bytes };
      this.drive.set(f.id, f);
      return this.json(r, 200, { id: f.id, name: f.name, appProperties: f.appProperties });
    }
    if (!id) return this.json(r, 200, { files: [...this.drive.values()].map(({ id: i, name, appProperties }) => ({ id: i, name, appProperties })) });
    const f = this.drive.get(id);
    if (!f) return this.json(r, 404, { error: { code: 404 } });
    if (method === "PATCH") f.bytes = body;
    if (method === "DELETE") this.drive.delete(id);
    if (method === "GET") return r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, contentType: "application/octet-stream", body: f.bytes });
    return this.json(r, 200, { id });
  }
}

/** The two parts of a Drive multipart upload: the JSON metadata, then the raw file. */
function parseMultipart(body: Buffer): { meta: Record<string, unknown>; bytes: Buffer } {
  const boundary = body.subarray(0, body.indexOf("\r\n"));
  const metaStart = body.indexOf("\r\n\r\n") + 4;
  const metaEnd = body.indexOf(boundary, metaStart) - 2;
  const fileStart = body.indexOf("\r\n\r\n", metaEnd) + 4;
  const fileEnd = body.lastIndexOf(boundary) - 2;
  return { meta: JSON.parse(body.subarray(metaStart, metaEnd).toString("utf8")) as Record<string, unknown>, bytes: body.subarray(fileStart, fileEnd) };
}

/** Read the founder's own database the way a second tab would: through the shared worker. */
export async function readDb<T = Record<string, unknown>>(page: Page, sql: string): Promise<T[]> {
  return page.evaluate(async (q) => {
    const w = window as unknown as { __probe?: Promise<{ query: (s: string) => Promise<{ rows: unknown[] }> }> };
    w.__probe ??= (async () => {
      const load = new Function("u", "return import(u)") as (u: string) => Promise<{ PGliteWorker: { create: (x: Worker, o: object) => Promise<{ query: (s: string) => Promise<{ rows: unknown[] }> }> } }>;
      const { PGliteWorker } = await load("/db/worker/index.js");
      const dataDir = "idb://gtm-dashboard";
      return PGliteWorker.create(new Worker("/db/worker.js", { type: "module" }), { dataDir, id: dataDir });
    })();
    return (await (await w.__probe).query(q)).rows;
  }, sql) as Promise<T[]>;
}
