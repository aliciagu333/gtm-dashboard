// DB-92: the run log, diagnostics and any export carry ids only — a canary token, email and
// name never appear. One redaction/hash function on every writer.
import { describe, expect, it } from "vitest";
import { maskText, hashPerson } from "@/lib/ai/mask";

describe("DB-92 run-log masking hashes people and strips secrets", () => {
  it("hashes an email in free text and never leaves it in the clear", async () => {
    const masked = await maskText("contact jane@acme.com about pricing");
    expect(masked).not.toContain("jane@acme.com");
    expect(masked).toContain(await hashPerson("jane@acme.com"));
  });

  it("strips a planted key and Google token", async () => {
    const masked = await maskText("key sk-ant-api03-SECRET and token ya29.SECRET");
    expect(masked).not.toContain("sk-ant-");
    expect(masked).not.toContain("ya29.");
  });

  it("hashPerson is stable and not reversible to the input", async () => {
    const h = await hashPerson("Jane Doe");
    expect(h).toEqual(await hashPerson("Jane Doe"));
    expect(h).not.toContain("Jane");
  });
});
