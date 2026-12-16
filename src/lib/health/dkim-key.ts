/**
 * DKIM key length (EM-54). A DKIM p= tag holds a base64 RSA public key, usually as a
 * SubjectPublicKeyInfo (SPKI) and sometimes as a bare PKCS#1 RSAPublicKey. We read just enough
 * DER to find the modulus and count its bits. Anything unreadable is 0 bits (never a pass).
 */

interface Tlv {
  tag: number;
  start: number; // first content byte
  end: number; // one past the last content byte
}

function readTlv(b: Uint8Array, at: number, limit: number): Tlv | null {
  if (at + 2 > limit) return null;
  const tag = b[at];
  let len = b[at + 1];
  let p = at + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n === 0 || n > 4 || p + n > limit) return null;
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + b[p + i];
    p += n;
  }
  if (p + len > limit) return null;
  return { tag, start: p, end: p + len };
}

/** Children of a constructed DER value. */
function children(b: Uint8Array, t: Tlv): Tlv[] | null {
  const out: Tlv[] = [];
  let p = t.start;
  while (p < t.end) {
    const c = readTlv(b, p, t.end);
    if (!c) return null;
    out.push(c);
    p = c.end;
  }
  return out;
}

const SEQUENCE = 0x30;
const INTEGER = 0x02;
const BIT_STRING = 0x03;

function integerBits(b: Uint8Array, t: Tlv): number {
  let p = t.start;
  while (p < t.end && b[p] === 0) p++;
  if (p >= t.end) return 0;
  return (t.end - p - 1) * 8 + (32 - Math.clz32(b[p]));
}

/** Bits of the modulus in an RSAPublicKey SEQUENCE { n INTEGER, e INTEGER }, or 0. */
function rsaPublicKeyBits(b: Uint8Array, seq: Tlv): number {
  if (seq.tag !== SEQUENCE) return 0;
  const parts = children(b, seq);
  if (!parts || parts.length !== 2 || parts[0].tag !== INTEGER || parts[1].tag !== INTEGER) return 0;
  return integerBits(b, parts[0]);
}

function base64ToBytes(s: string): Uint8Array | null {
  const clean = s.replace(/\s+/g, "");
  if (clean === "" || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) return null;
  try {
    return Uint8Array.from(atob(clean), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/** The RSA key length in bits of a DKIM p= value; 0 when empty, revoked or unreadable. */
export function dkimKeyBits(p: string): number {
  const b = base64ToBytes(p);
  if (!b) return 0;
  const top = readTlv(b, 0, b.length);
  if (!top || top.tag !== SEQUENCE || top.end !== b.length) return 0;
  const parts = children(b, top);
  if (!parts) return 0;
  // SPKI: SEQUENCE { AlgorithmIdentifier SEQUENCE, subjectPublicKey BIT STRING }
  if (parts.length === 2 && parts[0].tag === SEQUENCE && parts[1].tag === BIT_STRING) {
    const bs = parts[1];
    if (bs.end - bs.start < 2 || b[bs.start] !== 0) return 0; // no unused bits allowed
    const inner = readTlv(b, bs.start + 1, bs.end);
    return inner ? rsaPublicKeyBits(b, inner) : 0;
  }
  // Bare PKCS#1 RSAPublicKey.
  return rsaPublicKeyBits(b, top);
}
