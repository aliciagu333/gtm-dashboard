import type { BrowserContext, Page } from "@playwright/test";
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
        const fail = localStorage.getItem("fake.gisError");
        if (fail) return void setTimeout(() => cfg.error_callback({ type: fail }), 20);
        setTimeout(() => cfg.callback({ access_token: "ya29.fake-" + Date.now(), token_type: "Bearer", expires_in: 3599, scope: cfg.scope }), 20);
      },
    }),
    revoke: (_t, done) => done && done(),
    hasGrantedAllScopes: () => true,
  } } };
})();`;

interface Asked {
  url: string;
  method: string;
  auth: string;
  body: Buffer;
}
interface Answer {
  status: number;
  type: string;
  body: Buffer;
}

/**
 * WebKit only: Playwright's route never sees a request that passes a service worker there (D423),
 * and the live path needs the worker, so the page's fetch hands Google's addresses to the test.
 */
const WEBKIT_FETCH = `(() => {
  const real = window.fetch.bind(window);
  const encode = (b) => { let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
  window.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.url || String(input);
    if (!/^https:\\/\\/(www\\.googleapis\\.com|dns\\.google)\\//.test(url)) return real(input, init);
    const req = new Request(input, init);
    const a = await window.__google({ url, method: req.method, auth: req.headers.get("authorization") || "", body: encode(new Uint8Array(await req.arrayBuffer())) });
    const bytes = Uint8Array.from(atob(a.body), (c) => c.charCodeAt(0));
    return new Response(a.status === 204 ? null : bytes, { status: a.status, headers: { "content-type": a.type } });
  };
})();`;

export class GoogleCloud {
  readonly drive = new Map<string, DriveFile>();
  readonly gmail: FakeGmail;
  driveDown = false;
  userinfoDown = false;
  gmailApiOff = false;
  private n = 0;

  constructor(readonly email = "founder@acme.example") {
    this.gmail = new FakeGmail({ address: email });
  }

  backups(): DriveFile[] {
    return [...this.drive.values()].filter((f) => f.appProperties?.gtmBackupId);
  }

  async install(context: BrowserContext): Promise<void> {
    if (context.browser()?.browserType().name() === "webkit") {
      await context.exposeBinding("__google", async (_page, q: { url: string; method: string; auth: string; body: string }) => {
        const a = await this.answer({ ...q, body: Buffer.from(q.body, "base64") });
        return { ...a, body: a.body.toString("base64") };
      });
      await context.addInitScript(GIS);
      await context.addInitScript(WEBKIT_FETCH);
      return;
    }
    await context.route("https://accounts.google.com/gsi/client", (r) => r.fulfill({ contentType: "text/javascript", body: GIS }));
    await context.route(/^https:\/\/(www\.googleapis\.com|dns\.google)\//, async (r) => {
      const q = r.request();
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
      if (q.method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
      const a = await this.answer({ url: q.url(), method: q.method(), auth: q.headers()["authorization"] ?? "", body: q.postDataBuffer() ?? Buffer.alloc(0) });
      return r.fulfill({ status: a.status, contentType: a.type, headers: cors, body: a.body });
    });
  }

  private json(status: number, body: unknown): Answer {
    return { status, type: "application/json", body: Buffer.from(JSON.stringify(body)) };
  }

  private async answer(q: Asked): Promise<Answer> {
    const url = new URL(q.url);
    if (url.hostname === "dns.google") return this.json(200, { Status: 3, Answer: [] });
    if (!q.auth.startsWith("Bearer ya29.fake-")) return this.json(401, { error: { code: 401 } });
    if (url.pathname === "/oauth2/v3/userinfo" && this.userinfoDown) return this.json(503, {});
    if (url.pathname === "/oauth2/v3/userinfo") return this.json(200, { email: this.email, email_verified: true, name: "Alex Founder" });
    if (url.pathname.startsWith("/gmail/v1/users/me/")) {
      if (this.gmailApiOff) return this.json(403, { error: { code: 403, message: "Gmail API has not been used in project 1 before or it is disabled.", errors: [{ reason: "accessNotConfigured" }] } });
      const out = await this.gmail.transport()({
        method: q.method as "GET" | "POST",
        path: url.pathname.slice("/gmail/v1/users/me/".length),
        query: Object.fromEntries(url.searchParams),
        body: q.body.length ? (JSON.parse(q.body.toString("utf8")) as Record<string, unknown>) : undefined,
        accessToken: "fake",
      });
      return this.json(out.status, out.body);
    }
    if (this.driveDown) return this.json(503, { error: { code: 503 } });
    return this.answerDrive(url, q.method, q.body);
  }

  private answerDrive(url: URL, method: string, body: Buffer): Answer {
    const id = url.pathname.split("/files/")[1];
    if (method === "POST") {
      const { meta, bytes } = parseMultipart(body);
      const f: DriveFile = { id: `file-${++this.n}`, name: String(meta.name), appProperties: meta.appProperties as Record<string, string> | undefined, bytes };
      this.drive.set(f.id, f);
      return this.json(200, { id: f.id, name: f.name, appProperties: f.appProperties });
    }
    if (!id) return this.json(200, { files: [...this.drive.values()].map(({ id: i, name, appProperties }) => ({ id: i, name, appProperties })) });
    const f = this.drive.get(id);
    if (!f) return this.json(404, { error: { code: 404 } });
    if (method === "PATCH") f.bytes = body;
    if (method === "DELETE") this.drive.delete(id);
    if (method === "GET") return { status: 200, type: "application/octet-stream", body: f.bytes };
    return this.json(200, { id });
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
