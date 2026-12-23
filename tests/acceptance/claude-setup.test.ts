// D264-D266: "Connect Claude" inside setup, checking a key before it is kept, and the request
// body the real Anthropic API accepts. Key store and quarantine calls are Tier 1 (D197).
import { afterEach, describe, expect, it, vi } from "vitest";
import { KeyStore, memoryBackend } from "@/lib/ai/keystore";
import { connectKey } from "@/lib/ai/connect-key";
import { anthropicTransport } from "@/lib/ai/transport";
import { callModel, type Transport } from "@/lib/ai/client";
import { modelForTier } from "@/lib/ai/registry";
import { createSetupApi } from "@/lib/app/setup-view";
import { ackDataNotice, confirmProfile, readSetupState } from "@/lib/setup/actions";
import type { ActionContext } from "@/lib/db/action";
import type { Db } from "@/lib/db/open";
import { openMemoryDb } from "../support/db";

const key = (tail: string) => ["sk", "ant", "api03", tail].join("-");
const KEY = key("FAKEKEY1");
const NOW = 1_700_000_000_000;

let db: Db | null = null;
afterEach(async () => {
  vi.unstubAllGlobals();
  await db?.close();
  db = null;
});

const owner = (ws: string): ActionContext => ({ role: "owner", ws, actorId: null });
async function open(): Promise<{ d: Db; ws: string }> {
  db = await openMemoryDb();
  const r = await db.query<{ id: string }>("select id from workspaces limit 1");
  return { d: db, ws: r.rows[0].id };
}
const answer = (status: number, body: unknown): Transport => async () => ({ status, headers: {}, body });
const okBody = { content: [{ type: "text", text: "pong" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } };
const errBody = (message: string) => ({ type: "error", error: { type: "invalid_request_error", message } });
const deps = (t: Transport) => ({ transport: () => t, nowMs: () => NOW, sleep: async () => {} });

describe("connectKey", () => {
  it("keeps a working key, trimmed, and checks it with that key", async () => {
    // @spec: docs/DECISIONS.md "A pasted key is tested before it is kept"
    const { d, ws } = await open();
    const store = new KeyStore({ backend: memoryBackend() });
    let used: unknown = null;
    const r = await connectKey(d, store, owner(ws), `  ${KEY}\n`, {
      ...deps(answer(200, okBody)),
      transport: (getKey) => async () => {
        used = await getKey();
        return { status: 200, headers: {}, body: okBody };
      },
    });
    expect(r).toMatchObject({ code: "ok", saved: true });
    expect(used).toBe(KEY);
    expect(await store.get()).toBe(KEY);
  });

  it("a key Anthropic refuses is never kept, and a working saved key stays", async () => {
    // @spec: docs/DECISIONS.md "A pasted key is tested before it is kept"
    const { d, ws } = await open();
    const store = new KeyStore({ backend: memoryBackend() });
    await store.save(key("GOODKEY1"));
    const r = await connectKey(d, store, owner(ws), KEY, deps(answer(401, errBody("invalid x-api-key"))));
    expect(r).toMatchObject({ code: "refused", saved: false });
    expect(await store.get()).toBe(key("GOODKEY1"));
  });

  it("a real key with no credit is kept, and the message says how to get the credit", async () => {
    // @spec: docs/DECISIONS.md "A pasted key is tested before it is kept"
    const { d, ws } = await open();
    const store = new KeyStore({ backend: memoryBackend() });
    const r = await connectKey(d, store, owner(ws), KEY, deps(answer(400, errBody("Your credit balance is too low to access the Anthropic API."))));
    expect(r).toMatchObject({ code: "no_credit", saved: true });
    expect(r.message).toMatch(/claim/i);
    expect(await store.get()).toBe(KEY);
  });

  it("refuses a Claude sign-in token or admin key without calling anyone", async () => {
    // @spec: docs/DECISIONS.md "A pasted key is tested before it is kept"
    const { d, ws } = await open();
    const store = new KeyStore({ backend: memoryBackend() });
    const t = vi.fn(answer(200, okBody));
    for (const bad of [["sk", "ant", "oat01", "FAKEKEY1"].join("-"), ["sk", "ant", "admin01", "FAKEKEY1"].join("-"), "hello"]) {
      expect(await connectKey(d, store, owner(ws), bad, deps(t))).toMatchObject({ code: "invalid", saved: false });
    }
    expect(t).not.toHaveBeenCalled();
    expect(await store.has()).toBe(false);
  });

  it("only the Owner can connect a key; anyone else is refused before the key is used", async () => {
    // @spec: docs/DECISIONS.md "A pasted key is tested before it is kept"
    const { d, ws } = await open();
    const store = new KeyStore({ backend: memoryBackend() });
    const t = vi.fn(answer(200, okBody));
    const r = await connectKey(d, store, { role: "member", ws, actorId: null }, KEY, deps(t));
    expect(r.saved).toBe(false);
    expect(t).not.toHaveBeenCalled();
    expect(await store.has()).toBe(false);
  });

  it("tests the saved key again when nothing new is pasted, without storing anything", async () => {
    // @spec: docs/DECISIONS.md "With an empty field the button tests the saved key again"
    const { d, ws } = await open();
    const store = new KeyStore({ backend: memoryBackend() });
    expect(await connectKey(d, store, owner(ws), "  ", deps(answer(200, okBody)))).toMatchObject({ code: "invalid", saved: false });
    await store.save(KEY);
    const save = vi.spyOn(store, "save");
    expect(await connectKey(d, store, owner(ws), "", deps(answer(200, okBody)))).toMatchObject({ code: "ok", saved: true });
    expect(await connectKey(d, store, owner(ws), "", deps(answer(401, errBody("invalid x-api-key"))))).toMatchObject({ code: "refused" });
    expect(save).not.toHaveBeenCalled();
    const t = vi.fn(answer(200, okBody));
    await connectKey(d, store, { role: "member", ws, actorId: null }, "", deps(t));
    expect(t).not.toHaveBeenCalled();
  });

  it("asks once, and a failed test says so plainly instead of promising a retry", async () => {
    // @spec: docs/DECISIONS.md "one request, 20 seconds at most"
    const { d, ws } = await open();
    const store = new KeyStore({ backend: memoryBackend() });
    const t = vi.fn(answer(529, errBody("overloaded")));
    const r = await connectKey(d, store, owner(ws), KEY, deps(t));
    expect(t).toHaveBeenCalledTimes(1);
    expect((t.mock.calls[0][0].body as { timeoutMs?: number }).timeoutMs).toBe(20_000);
    expect(r).toMatchObject({ code: "unchecked", saved: true });
    expect(r.message).not.toMatch(/retrying|waiting/i);
  });

  it("does not keep a key that covers a whole organization, because every request would need a workspace", async () => {
    // @spec: docs/DECISIONS.md "A key whose scope is the whole organization is refused"
    const { d, ws } = await open();
    const store = new KeyStore({ backend: memoryBackend() });
    const r = await connectKey(d, store, owner(ws), KEY, deps(answer(400, errBody("anthropic-workspace-id header is required"))));
    expect(r).toMatchObject({ code: "refused", saved: false });
    expect(r.message).toMatch(/workspace/i);
    expect(await store.has()).toBe(false);
  });

  it("keeps a good key whose workspace has only reached its spending limit", async () => {
    // @spec: docs/DECISIONS.md "A key whose scope is the whole organization is refused"
    const { d, ws } = await open();
    const store = new KeyStore({ backend: memoryBackend() });
    const r = await connectKey(d, store, owner(ws), KEY, deps(answer(400, errBody("You have reached your specified workspace API usage limits. You will regain access on 2027-01-01 at 00:00 UTC."))));
    expect(r).toMatchObject({ code: "unchecked", saved: true });
    expect(r.message).not.toMatch(/organization/i);
  });
});

describe("the real Anthropic request", () => {
  it("sends only fields the Messages API knows, with thinking off or low so small answers fit", async () => {
    // @spec: docs/DECISIONS.md "The real transport now drops both fields"
    const sent: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify(okBody), { status: 200 });
    });
    const transport = anthropicTransport(() => KEY);
    for (const tier of ["small", "mid", "large"] as const) {
      const r = await callModel(
        { tier, messages: [{ role: "user", content: "x" }], maxTokens: 400, schemaName: "qx_output" },
        { transport, nowMs: () => NOW, sleep: async () => {}, defaultTimeoutMs: 60_000 },
      );
      expect(r.outcome).toBe("ok");
    }
    for (const b of sent) {
      expect(Object.keys(b).filter((k) => !["model", "max_tokens", "messages", "system", "tools", "container", "thinking", "output_config"].includes(k))).toEqual([]);
    }
    const byModel = new Map(sent.map((b) => [b.model, b]));
    expect(byModel.get(modelForTier("small").id)?.thinking).toEqual({ type: "disabled" });
    expect(byModel.get(modelForTier("mid").id)?.thinking).toEqual({ type: "between_tools" });
    expect(byModel.get(modelForTier("large").id)).toMatchObject({ output_config: { effort: "low" } });
    expect(byModel.get(modelForTier("large").id)).not.toHaveProperty("thinking");
  });

  it("a token count request is passed on unchanged", async () => {
    // @spec: docs/DECISIONS.md "The real transport now drops both fields"
    let body: unknown = null;
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      return new Response("{}", { status: 200 });
    });
    const req = { model: modelForTier("small").id, messages: [] };
    await anthropicTransport(() => KEY)({ url: "https://api.anthropic.com/v1/messages/count_tokens", headers: {}, body: req });
    expect(body).toEqual(req);
  });
});

describe("Connect Claude in setup", () => {
  it("comes right after the notice, can be skipped, and is done once a key is saved", async () => {
    // @spec: docs/DECISIONS.md "Setup gains a step \"Connect Claude\" between the data-use notice and \"Your company\""
    const { d, ws } = await open();
    const store = new KeyStore({ backend: memoryBackend() });
    const api = createSetupApi(d, ws, null, store);
    expect((await api.load()).resumeId).toBe("notice");
    await ackDataNotice(d, owner(ws));
    const v = await api.load();
    expect(v.resumeId).toBe("claude");
    expect(v.steps.map((s) => s.id).slice(0, 3)).toEqual(["notice", "claude", "company"]);
    expect(v.claude).toEqual({ masked: null });
    api.skipClaude();
    expect((await api.load()).resumeId).toBe("company");

    const fresh = createSetupApi(d, ws, null, store);
    await store.save(KEY);
    const done = await fresh.load();
    expect(done.resumeId).toBe("company");
    expect(done.claude?.masked).toMatch(/^sk-ant-/);
    expect(done.claude?.masked).not.toContain("FAKEKEY1");
  });

  it("never pulls a founder back who already finished the company step without a key", async () => {
    // @spec: docs/DECISIONS.md "Setup gains a step \"Connect Claude\" between the data-use notice and \"Your company\""
    const { d, ws } = await open();
    await ackDataNotice(d, owner(ws));
    const s = await readSetupState(d, ws);
    await confirmProfile(d, owner(ws), { fields: { product: "Docs search", customer: "Support teams", value: "Faster answers", offering_kind: "product" }, base: s.version });
    const v = await createSetupApi(d, ws, null, new KeyStore({ backend: memoryBackend() })).load();
    expect(v.resumeId).toBe("stage");
  });
});
