// CSV fixtures for BP-05a's step-0 import (DB-96, SEC-32, UI-68): built in code so the exact
// bytes (BOM, cp1252, UTF-16, CRLF inside quotes) are explicit and reviewable.
const enc = new TextEncoder();

export const BOM = new Uint8Array([0xef, 0xbb, 0xbf]);

export function bytes(...parts: Array<string | Uint8Array>): Uint8Array {
  const chunks = parts.map((p) => (typeof p === "string" ? enc.encode(p) : p));
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

export const blob = (b: Uint8Array, type = "text/csv"): Blob => new Blob([b as unknown as BlobPart], { type });

/** "Müller GmbH" in Windows-1252 (ü = 0xFC), as Excel on Windows saves it. */
export function cp1252Csv(): Uint8Array {
  return bytes("name,domain\r\n", new Uint8Array([0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72]), " GmbH,mueller.example\r\n");
}

/** UTF-16 LE with BOM. */
export function utf16leCsv(text: string): Uint8Array {
  const out = new Uint8Array(2 + text.length * 2);
  out[0] = 0xff;
  out[1] = 0xfe;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    out[2 + i * 2] = c & 0xff;
    out[3 + i * 2] = c >> 8;
  }
  return out;
}

/** BOM + semicolons (EU Excel) + a quoted field with a CRLF + a formula cell + a leading zero. */
export function euCsv(): Uint8Array {
  return bytes(BOM, 'name;domain;note\r\n', 'Acme;acme.example;"line one\r\nline two"\r\n', '=HYPERLINK("http://x.example","click");formula.example;x\r\n', "Zero Co;zero.example;00123\r\n");
}

/** n data rows, every 10,000th row bad (no domain); one formula cell at row 2. */
export function bigCsv(n: number): Uint8Array {
  const lines = ["name,domain"];
  for (let i = 1; i <= n; i++) {
    if (i === 2) lines.push("=1+1,formula.example");
    else if (i % 10_000 === 0) lines.push(`Bad ${i},`);
    else lines.push(`Company ${i},c${i}.example`);
  }
  return bytes(BOM, lines.join("\n") + "\n");
}
