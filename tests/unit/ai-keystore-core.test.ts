// D152 (owner-approved 2026-12-06): mutation coverage for the key store (src/lib/ai/keystore.ts,
// SEC-52) and the non-production recipient guard (src/lib/send-guard.ts, JOB-11), now in the
// Stryker safety core. A minimal in-memory IndexedDB stands in for the browser's.
import { describe, it, expect, afterEach } from "vitest";
import { KeyStore, memoryBackend, idbBackend, maskKey, isAnthropicKeyShape, type KvBackend } from "@/lib/ai/keystore";
import { assertAllowedRecipient, RecipientNotAllowedError } from "@/lib/send-guard";

// D156: fake keys stay short (under the secret scanner's 20-char run) and are built with join().
const KEY = ["sk", "ant", "api03", "FAKEKEY1"].join("-");

/** A tiny IndexedDB: one database of named stores, async success callbacks, optional failure. */
function installFakeIdb(fail: { open?: boolean; request?: boolean } = {}) {
  const dbs = new Map<string, Map<string, Map<string, unknown>>>();
  const log: string[] = [];
  const req = <T>(run: () => T) => {
    const r: { result?: T; error?: unknown; onsuccess?: () => void; onerror?: () => void } = {};
    queueMicrotask(() => {
      if (fail.request) {
        r.error = new Error("request failed");
        r.onerror?.();
      } else {
        r.result = run();
        r.onsuccess?.();
      }
    });
    return r;
  };
  const indexedDB = {
    open(name: string, version: number) {
      log.push(`open:${name}:${version}`);
      const r: Record<string, unknown> & { onupgradeneeded?: () => void; onsuccess?: () => void; onerror?: () => void } = {};
      queueMicrotask(() => {
        if (fail.open) {
          r.error = new Error("open failed");
          r.onerror?.();
          return;
        }
        let stores = dbs.get(name);
        const fresh = !stores;
        if (!stores) dbs.set(name, (stores = new Map()));
        const s = stores;
        r.result = {
          createObjectStore(n: string) {
            log.push(`create:${n}`);
            s.set(n, new Map());
          },
          transaction(n: string, mode: string) {
            log.push(`tx:${n}:${mode}`);
            const st = s.get(n);
            if (!st) throw new Error(`no store ${n}`);
            return {
              objectStore: () => ({
                get: (k: string) => req(() => st.get(k)),
                put: (v: unknown, k: string) => req(() => (st.set(k, v), k)),
                delete: (k: string) => req(() => (st.delete(k), undefined)),
              }),
            };
          },
        };
        if (fresh) r.onupgradeneeded?.();
        r.onsuccess?.();
      });
      return r;
    },
  };
  (globalThis as { indexedDB?: unknown }).indexedDB = indexedDB;
  return { dbs, log };
}

afterEach(() => {
  delete (globalThis as { indexedDB?: unknown }).indexedDB;
});

describe("idbBackend", () => {
  it("stores, reads and deletes in its own database and store", async () => {
    const { dbs, log } = installFakeIdb();
    const b = idbBackend();
    expect(await b.get("x")).toBeNull();
    await b.set("x", { a: 1 });
    expect(await b.get("x")).toEqual({ a: 1 });
    await b.del("x");
    expect(await b.get("x")).toBeNull();
    expect([...dbs.keys()]).toEqual(["gtm-keystore"]);
    expect([...dbs.get("gtm-keystore")!.keys()]).toEqual(["kv"]);
    expect(log).toContain("open:gtm-keystore:1");
    expect(log.filter((l) => l.startsWith("create:"))).toEqual(["create:kv"]);
    expect(log).toContain("tx:kv:readonly");
    expect(log.filter((l) => l === "tx:kv:readwrite")).toHaveLength(2);
  });
  it("set resolves to undefined and keeps the value under the key", async () => {
    const { dbs } = installFakeIdb();
    const b = idbBackend();
    expect(await b.set("k", "v")).toBeUndefined();
    expect(await b.del("nope")).toBeUndefined();
    expect(dbs.get("gtm-keystore")!.get("kv")!.get("k")).toBe("v");
  });
  it("a failed open or request rejects", async () => {
    installFakeIdb({ open: true });
    await expect(idbBackend().get("x")).rejects.toThrow("open failed");
    installFakeIdb({ request: true });
    await expect(idbBackend().get("x")).rejects.toThrow("request failed");
  });
  it("round-trips a key through KeyStore", async () => {
    installFakeIdb();
    const ks = new KeyStore({ backend: idbBackend() });
    await ks.save(KEY);
    expect(await ks.get()).toBe(KEY);
  });
});

describe("KeyStore", () => {
  /** A backend that records every key it is asked for. */
  function spying(): KvBackend & { keys: string[]; inner: KvBackend } {
    const inner = memoryBackend();
    const keys: string[] = [];
    return {
      keys,
      inner,
      get: (k) => (keys.push(`get:${k}`), inner.get(k)),
      set: (k, v) => (keys.push(`set:${k}`), inner.set(k, v)),
      del: (k) => (keys.push(`del:${k}`), inner.del(k)),
    };
  }

  it("uses separate entries for the wrapping key and the ciphertext", async () => {
    const b = spying();
    const ks = new KeyStore({ backend: b });
    await ks.save(KEY);
    expect(b.keys).toEqual(["get:ai.wrapKey", "set:ai.wrapKey", "set:ai.key"]);
    const ct = (await b.inner.get("ai.key")) as { iv: number[]; ct: number[] };
    expect(ct.iv).toHaveLength(12);
    expect(JSON.stringify(ct)).not.toContain("FAKEKEY1");
  });
  it("reuses the stored wrapping key, so an earlier save still decrypts", async () => {
    const b = spying();
    const ks = new KeyStore({ backend: b });
    await ks.save(KEY);
    const wrap = await b.inner.get("ai.wrapKey");
    await ks.save(KEY + "2");
    expect(await b.inner.get("ai.wrapKey")).toBe(wrap);
    expect(await new KeyStore({ backend: b.inner }).get()).toBe(KEY + "2");
  });
  it("the wrapping key is non-extractable", async () => {
    const b = memoryBackend();
    await new KeyStore({ backend: b }).save(KEY);
    const wrap = (await b.get("ai.wrapKey")) as CryptoKey;
    expect(wrap.extractable).toBe(false);
    await expect(globalThis.crypto.subtle.exportKey("raw", wrap)).rejects.toThrow();
  });
  it("get is null when either half is missing", async () => {
    const b = memoryBackend();
    const ks = new KeyStore({ backend: b });
    expect(await ks.get()).toBeNull();
    await ks.save(KEY);
    await b.del("ai.wrapKey");
    expect(await ks.get()).toBeNull();
    await ks.save(KEY);
    await b.del("ai.key");
    expect(await ks.get()).toBeNull();
  });
  it("has and remove", async () => {
    const b = memoryBackend();
    const ks = new KeyStore({ backend: b });
    expect(await ks.has()).toBe(false);
    await ks.save(KEY);
    expect(await ks.has()).toBe(true);
    await ks.remove();
    expect(await ks.has()).toBe(false);
    expect(await b.get("ai.wrapKey")).toBeNull();
  });
});

describe("maskKey and isAnthropicKeyShape", () => {
  it("masks to first 7 … last 4, and fully hides short input", () => {
    expect(maskKey(KEY)).toBe("sk-ant-…KEY1");
    expect(maskKey("sk-ant-1234")).toBe("sk-ant-…");
    expect(maskKey("sk-ant-12345")).toBe("sk-ant-…2345");
  });
  it("accepts a trimmed key shape and rejects anything around it", () => {
    expect(isAnthropicKeyShape(KEY)).toBe(true);
    expect(isAnthropicKeyShape(`  ${KEY}\n`)).toBe(true);
    expect(isAnthropicKeyShape(`x${KEY}`)).toBe(false);
    expect(isAnthropicKeyShape(`${KEY} x`)).toBe(false);
    expect(isAnthropicKeyShape("sk-ant-short")).toBe(false);
  });
});

describe("assertAllowedRecipient (JOB-11)", () => {
  it("names the refused recipient in a plain error", () => {
    let err: unknown = null;
    try {
      assertAllowedRecipient({ appEnv: "staging", to: "prospect@example.com", allowlist: ["me@example.com"] });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(RecipientNotAllowedError);
    const e = err as RecipientNotAllowedError;
    expect(e.name).toBe("RecipientNotAllowedError");
    expect(e.to).toBe("prospect@example.com");
    expect(e.message).toBe("recipient prospect@example.com is not on the non-production test-recipient allowlist");
  });
});
