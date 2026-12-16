// Contracts wave CT-W (D203): the provider registry. Until a home prompt registers its real
// module, every seam answers with a fail-closed default, so a consumer merged early can never
// send, approve, draft or forget an opt-out by accident (BR-10, CC-20).
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { NOT_BUILT, NotBuiltError, provide, provider, isProvided, resetProvidersForTest, setProviderForTest, type ProviderName } from "@/lib/contracts/providers";
import { CONTRACTS } from "@/lib/contracts/registry";
import { createFakeSendGate } from "../../support/contracts/wave";
import { passingBpsFromBuildLog } from "../../../tooling/checks/bug-presence.mjs";

afterEach(() => resetProvidersForTest());
const WS = "ws_1";

describe("fail-closed defaults (NOT_BUILT)", () => {
  it("nothing can send and no cap is left", async () => {
    expect(await provider("send-gate").canSend(WS, { stepId: "st_1" })).toMatchObject({ ok: false, unknown: true });
    expect(await provider("send-gate").capLeftToday(WS)).toBe(0);
  });
  it("nothing is approved", async () => {
    expect(await provider("approvals-read").live(WS, { type: "sequence", id: "s" })).toBeNull();
    expect(await provider("approvals-read").coversCurrentContent(WS, { type: "reply", id: "r" }, "h")).toBe(false);
  });
  it("everyone counts as suppressed, and an opt-out write is refused loudly, never dropped", async () => {
    expect(await provider("suppression-check").isSuppressed(WS, { email: "jo@acme.example" })).toBe(true);
    await expect(provider("suppression-write").suppress(WS, { email: "jo@acme.example" }, "reply_opt_out")).rejects.toBeInstanceOf(NotBuiltError);
  });
  it("no legal identity, no draft input, no proof use: nothing can be drafted or footed", async () => {
    expect(await provider("legal-identity-read").current(WS)).toBeNull();
    expect((await provider("legal-identity-read").missing(WS)).length).toBeGreaterThan(0);
    expect(await provider("draft-input").forAccount(WS, "acc_1")).toBeNull();
    expect(provider("proof-policy").allows("named", "name")).toBe(false);
  });
  it("a learning change cannot start and any health reading rolls back", async () => {
    await expect(provider("learning-canary").start(WS, { changeId: "c", bucket: "b", approvedBy: "u" }, 0.1)).rejects.toBeInstanceOf(NotBuiltError);
    expect(await provider("learning-canary").share(WS, "b")).toBe(0);
    expect(provider("learning-canary").shouldRollback({ sends: 0, bounceRate: null, complaintRate: null, ownerRejectRateDelta: null, probWorse: null })).toBe(true);
  });
  it("a restore keeps sending held: the hold never reads as finished (DB-101)", async () => {
    expect(await provider("restore-hold").active({} as never)).toBe(true);
    expect(await provider("restore-hold").catchUp({} as never, WS, { searchReplies: async () => [], nowMs: 0 })).toEqual({ cleared: false });
  });
  it("writes that would be lost (events, notifications) throw instead of pretending to succeed", async () => {
    await expect(provider("events-append").append(WS, { type: "approve", accountId: null, personId: null, actor: "user", data: {}, occurredAt: "2026-12-07T00:00:00Z" })).rejects.toBeInstanceOf(NotBuiltError);
    await expect(provider("notify-founder").notify(WS, { kind: "other", title: "x", safety: false })).rejects.toBeInstanceOf(NotBuiltError);
  });
  it("readers with nothing built return empty lists", async () => {
    expect(await provider("meetings-read").between(WS, "a", "b")).toEqual([]);
    expect(await provider("deals-read").open(WS)).toEqual([]);
    expect(await provider("reply-intents").since(WS, "a")).toEqual([]);
  });
});

describe("registration", () => {
  it("a registered module replaces the default, once only", async () => {
    expect(isProvided("send-gate")).toBe(false);
    provide("send-gate", createFakeSendGate({}));
    expect(await provider("send-gate").canSend(WS, { stepId: "st_1" })).toEqual({ ok: true });
    expect(() => provide("send-gate", createFakeSendGate({}))).toThrow(/already registered/);
    setProviderForTest("send-gate", undefined);
    expect(isProvided("send-gate")).toBe(false);
  });

  it("every provider name is a registered contract, and every CT-W contract has a provider", () => {
    const names = Object.keys(NOT_BUILT) as ProviderName[];
    const contractNames = new Set(CONTRACTS.map((c) => c.name));
    for (const n of names) expect({ n, contract: contractNames.has(n) }).toEqual({ n, contract: true });
  });

  it("every provider whose home prompt is logged passing is registered in providers-real.ts", () => {
    const real = readFileSync("src/lib/contracts/providers-real.ts", "utf8");
    const passing: string[] = passingBpsFromBuildLog(process.cwd());
    for (const c of CONTRACTS.filter((x) => x.name in NOT_BUILT && passing.includes(x.home))) {
      expect({ c: c.name, registered: real.includes(`provide("${c.name}"`) }).toEqual({ c: c.name, registered: true });
    }
  });
});
