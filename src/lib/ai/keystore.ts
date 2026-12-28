/**
 * The founder's own Anthropic key store (FOUNDATION_ZERO_COST, bug SEC-52). The key is wrapped
 * with a non-exportable WebCrypto AES-GCM key and kept in its OWN backend (IndexedDB in the
 * browser), separate from the PGlite database — so a database backup, a diagnostics export or
 * the audit log can never carry the key. The UI only ever shows a masked form.
 */
export interface KvBackend {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

/** An in-memory backend (tests, and a fallback when IndexedDB is unavailable). */
export function memoryBackend(): KvBackend {
  const m = new Map<string, unknown>();
  return {
    async get(k) {
      return m.has(k) ? m.get(k) : null;
    },
    async set(k, v) {
      m.set(k, v);
    },
    async del(k) {
      m.delete(k);
    },
  };
}

const DB_NAME = "gtm-keystore";
const STORE = "kv";

/** An IndexedDB backend. Structured clone keeps a non-exportable CryptoKey usable across loads. */
export function idbBackend(): KvBackend {
  const open = (): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> => {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      const request = fn(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result as T);
      request.onerror = () => reject(request.error);
    });
  };
  return {
    get: (k) => tx<unknown>("readonly", (s) => s.get(k)).then((v) => v ?? null),
    set: (k, v) => tx<unknown>("readwrite", (s) => s.put(v, k)).then(() => undefined),
    del: (k) => tx<unknown>("readwrite", (s) => s.delete(k)).then(() => undefined),
  };
}

/** Every stored key goes, data vendors' keys too ("Delete everything on this device", D275). */
export function clearKeys(): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction(STORE, "readwrite");
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => {
        req.result.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

const WRAP_KEY = "ai.wrapKey";
const CIPHER_KEY = "ai.key";

interface Ciphertext {
  iv: number[];
  ct: number[];
}

export class KeyStore {
  private readonly backend: KvBackend;
  /** The stored ciphertext's slot: the Anthropic key, or `vendor:<id>` for a data vendor's key (BP-30, D630). */
  private readonly slot: string;

  constructor(opts: { backend: KvBackend; name?: string }) {
    this.backend = opts.backend;
    this.slot = opts.name ? `${CIPHER_KEY}:${opts.name}` : CIPHER_KEY;
  }

  private subtle(): SubtleCrypto {
    return (globalThis.crypto as Crypto).subtle;
  }

  private async wrappingKey(): Promise<CryptoKey> {
    const existing = await this.backend.get(WRAP_KEY);
    if (existing) return existing as CryptoKey;
    // extractable=false: the wrapping key can never be read back out, only used to de/encrypt.
    const key = await this.subtle().generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    await this.backend.set(WRAP_KEY, key);
    return key;
  }

  async save(raw: string): Promise<void> {
    const key = await this.wrappingKey();
    const iv = (globalThis.crypto as Crypto).getRandomValues(new Uint8Array(12));
    const ct = await this.subtle().encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(raw));
    await this.backend.set(this.slot, { iv: Array.from(iv), ct: Array.from(new Uint8Array(ct)) } satisfies Ciphertext);
  }

  async get(): Promise<string | null> {
    const stored = (await this.backend.get(this.slot)) as Ciphertext | null;
    const key = (await this.backend.get(WRAP_KEY)) as CryptoKey | null;
    if (!stored || !key) return null;
    const pt = await this.subtle().decrypt({ name: "AES-GCM", iv: new Uint8Array(stored.iv) }, key, new Uint8Array(stored.ct));
    return new TextDecoder().decode(pt);
  }

  async has(): Promise<boolean> {
    return (await this.backend.get(this.slot)) != null;
  }

  async remove(): Promise<void> {
    await this.backend.del(this.slot);
    // The wrapping key is shared by every slot; only the Anthropic key's removal drops it.
    if (this.slot === CIPHER_KEY) await this.backend.del(WRAP_KEY);
  }
}

/** A masked form safe to show in the UI: first 7 chars … last 4. */
export function maskKey(raw: string): string {
  if (raw.length <= 11) return "sk-ant-…";
  return `${raw.slice(0, 7)}…${raw.slice(-4)}`;
}

/** A loose shape check for an Anthropic key (not validation — the Test button does that). */
export function isAnthropicKeyShape(raw: string): boolean {
  return /^sk-ant-[A-Za-z0-9._-]{8,}$/.test(raw.trim());
}
