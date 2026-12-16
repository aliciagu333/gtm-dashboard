// A small RFC 5322 / RFC 2047 decoder for tests (EM-09, EM-13). It decodes the base64url raw
// message Gmail's messages.send expects, unfolds headers, decodes encoded words (B and Q) and
// returns the text/plain part (single part or the first text/plain of a multipart).
function b64urlToUtf8(s: string): string {
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

function decodeWords(v: string): string {
  return v
    .replace(/\?=\s+=\?/g, "?==?")
    .replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_m, _cs: string, enc: string, data: string) =>
      enc.toUpperCase() === "B"
        ? Buffer.from(data, "base64").toString("utf8")
        : Buffer.from(data.replace(/_/g, " ").replace(/=([0-9A-Fa-f]{2})/g, (_x, h: string) => String.fromCharCode(parseInt(h, 16))), "latin1").toString("utf8"),
    );
}

function unquoteName(v: string): string {
  const m = /^\s*(.*?)\s*<[^>]+>\s*$/.exec(v);
  let name = m ? m[1] : "";
  if (name.startsWith('"') && name.endsWith('"')) name = name.slice(1, -1).replace(/\\(.)/g, "$1");
  return decodeWords(name);
}

export function decodeRaw(raw: string) {
  const msg = b64urlToUtf8(raw);
  const split = msg.indexOf("\r\n\r\n");
  const head = msg.slice(0, split);
  const body = msg.slice(split + 4);
  const headerLines = head.split("\r\n");
  const unfolded = head.replace(/\r\n[ \t]+/g, " ").split("\r\n");
  const h = (name: string) => unfolded.find((l) => l.toLowerCase().startsWith(name.toLowerCase() + ":"))?.slice(name.length + 1).trim() ?? "";
  const ctype = h("Content-Type");
  const boundary = /boundary="?([^";]+)"?/i.exec(ctype)?.[1] ?? null;
  let textPart = body;
  if (boundary) {
    const parts = body.split(`--${boundary}`);
    const plain = parts.find((p) => /content-type:\s*text\/plain/i.test(p)) ?? "";
    const i = plain.indexOf("\r\n\r\n");
    textPart = plain.slice(i + 4).replace(/\r\n$/, "");
    if (/content-transfer-encoding:\s*base64/i.test(plain.slice(0, i))) textPart = Buffer.from(textPart.replace(/\s+/g, ""), "base64").toString("utf8");
  }
  return { headerLines, subject: decodeWords(h("Subject")), fromName: unquoteName(h("From")), boundary, textPart };
}
