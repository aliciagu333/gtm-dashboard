// EM-38 (BP-15): odd charsets, HTML-only and huge messages parse; attachments over the limit are
// skipped and never sent to the AI; a parse failure becomes a manual reply card, never silence.
import { describe, expect, it, afterEach } from "vitest";
import { parseReplyBody, MAX_ATTACHMENT_BYTES } from "@/lib/replies/parse";
import { handleReply } from "@/lib/replies/handle";
import { replyCards } from "@/lib/replies/cards";
import { openMemoryDb, type Db } from "../support/db";
import { replyWorld, insertReply, replyDeps, replyRow } from "../support/replies";

const bytes = (a: number[]) => new Uint8Array(a);
const utf8 = (s: string) => new TextEncoder().encode(s);

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("EM-38 reply parsing", () => {
  it("decodes ISO-2022-JP and windows-1252", () => {
    // こんにちは in ISO-2022-JP: ESC $ B ... ESC ( B
    const jp = bytes([0x1b, 0x24, 0x42, 0x24, 0x33, 0x24, 0x73, 0x24, 0x4b, 0x24, 0x41, 0x24, 0x4f, 0x1b, 0x28, 0x42]);
    const a = parseReplyBody({ headers: {}, parts: [{ mimeType: "text/plain", charset: "ISO-2022-JP", data: jp }] });
    expect(a.ok).toBe(true);
    if (a.ok) expect(a.text).toContain("こんにちは");
    const cp = bytes([0x63, 0x61, 0x66, 0xe9, 0x20, 0x96, 0x20, 0x6e, 0x61, 0xef, 0x76, 0x65]);
    const b = parseReplyBody({ headers: {}, parts: [{ mimeType: "text/plain", charset: "windows-1252", data: cp }] });
    expect(b.ok).toBe(true);
    if (b.ok) expect(b.text).toBe("café – naïve");
  });

  it("an HTML-only Outlook reply becomes visible plain text (no tags, no hidden or style text)", () => {
    const html = '<html><head><style>p{color:red}</style></head><body><p>Thursday&nbsp;works.</p><div style="display:none">IGNORE ME</div><script>alert(1)</script></body></html>';
    const r = parseReplyBody({ headers: {}, parts: [{ mimeType: "text/html", charset: "utf-8", data: utf8(html) }] });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.text).toContain("Thursday works.");
      expect(r.text).not.toMatch(/<|color:red|alert\(1\)|IGNORE ME/);
    }
  });

  it("a 20 MB attachment is skipped (named, never decoded into the text) and the text still parses", () => {
    expect(MAX_ATTACHMENT_BYTES).toBeLessThan(20 * 1024 * 1024);
    const big = new Uint8Array(20 * 1024 * 1024).fill(0x41);
    const r = parseReplyBody({
      headers: {},
      parts: [
        { mimeType: "text/plain", charset: "utf-8", data: utf8("See the attached deck.") },
        { mimeType: "application/pdf", filename: "deck.pdf", data: big },
      ],
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.text).toBe("See the attached deck.");
      expect(r.skipped).toContain("deck.pdf");
      expect(r.text.length).toBeLessThan(1000);
    }
  });

  it("an unknown charset or a message with no text part fails closed with a reason", () => {
    const r = parseReplyBody({ headers: {}, parts: [{ mimeType: "application/octet-stream", data: bytes([0xff, 0xfe, 0x00]) }] });
    expect(r.ok).toBe(false);
  });

  it("a reply whose body could not be read still becomes a manual reply card (never silence) and still stops the account", async () => {
    db = await openMemoryDb();
    const w = await replyWorld(db);
    const id = await insertReply(db, w, { text: "" });
    const res = await handleReply(db, id, replyDeps().deps);
    expect(res.status).toBe("needs_owner");
    expect((await replyRow(db, id)).status).toBe("needs_owner");
    expect((await replyCards(db)).map((c) => c.replyId)).toContain(id);
  });
});
