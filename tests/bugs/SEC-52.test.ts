// SEC-52: the AI key lives only in its own store — never in backups, logs or reports.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, snapshot, type Db } from "../support/db";
import { KeyStore, memoryBackend, maskKey } from "@/lib/ai/keystore";
import { redactSecrets } from "@/lib/diagnostics/redact";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});
// D156: short fake key (under the secret-scanner's 20-char run) matching the repo convention.
const KEY = "sk-ant-api03-FAKEPLANTED";

describe("SEC-52 the key never reaches a backup, log or report", () => {
  it("the key store is separate from the database dump", async () => {
    db = await openMemoryDb();
    const store = new KeyStore({ backend: memoryBackend() });
    await store.save(KEY);
    const dump = await snapshot(db);
    const text = Buffer.from(await (dump as Blob).arrayBuffer()).toString("latin1");
    expect(text).not.toContain("sk-ant-");
  });

  it("a diagnostics report with the key accidentally attached is redacted", () => {
    const report = JSON.stringify(redactSecrets({ note: "debug", apiKey: KEY, inline: `used ${KEY}` }));
    expect(report).not.toContain("sk-ant-");
  });

  it("maskKey shows only a prefix and the last 4 chars", () => {
    const masked = maskKey(KEY);
    expect(masked).not.toContain("PLANTED");
    expect(masked.startsWith("sk-ant-")).toBe(true);
    expect(masked.endsWith(KEY.slice(-4))).toBe(true);
  });
});
