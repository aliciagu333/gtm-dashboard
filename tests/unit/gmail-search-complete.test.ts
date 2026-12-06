import { describe, it, expect } from "vitest";
import { GmailAdapter, SEARCH_MAX_PAGES, type GmailRequest } from "@/lib/mail/gmail";

// A reply check must never skip a reply it didn't see: a "complete" search pages until Gmail has
// no more, and fails (so the checkpoint doesn't move) instead of returning a cut-off list.

function pagedTransport(totalPages: number) {
  const calls: GmailRequest[] = [];
  const transport = async (req: GmailRequest) => {
    calls.push(req);
    const page = Number(req.query?.pageToken ?? "0");
    const messages = Array.from({ length: 100 }, (_, i) => ({ id: `m${page}_${i}`, threadId: `t${page}_${i}` }));
    return { status: 200, body: { messages, ...(page + 1 < totalPages ? { nextPageToken: String(page + 1) } : {}) } };
  };
  return { calls, transport };
}

const token = () => ({ accessToken: "ya29.TESTONLY", scopes: [], email: "founder@example.com", expiresAtMs: 10 * 3_600_000 });

describe("GmailAdapter.search complete", () => {
  it("pages past the max until Gmail has no more", async () => {
    const t = pagedTransport(7);
    const gmail = new GmailAdapter({ transport: t.transport, getToken: token, nowMs: () => 0 });
    const r = await gmail.search("in:inbox", 500, { complete: true });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data).toHaveLength(700);
    expect(t.calls).toHaveLength(7);
  });

  it("fails instead of returning a cut-off list", async () => {
    const t = pagedTransport(SEARCH_MAX_PAGES + 3);
    const gmail = new GmailAdapter({ transport: t.transport, getToken: token, nowMs: () => 0 });
    const r = await gmail.search("in:inbox", 500, { complete: true });
    expect(r.ok).toBe(false);
    expect(t.calls).toHaveLength(SEARCH_MAX_PAGES);
  });

  it("a normal search still stops at max", async () => {
    const t = pagedTransport(7);
    const gmail = new GmailAdapter({ transport: t.transport, getToken: token, nowMs: () => 0 });
    const r = await gmail.search("in:inbox", 150);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data).toHaveLength(150);
    expect(t.calls).toHaveLength(2);
  });
});
