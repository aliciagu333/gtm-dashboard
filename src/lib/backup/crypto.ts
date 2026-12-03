/**
 * Backup checksums (ARCHITECTURE_V2_INTEGRITY §3). SHA-256 over the exact bytes stored in
 * Drive, computed with the Web Crypto API (available in the browser and in Node 24). Used to
 * prove a downloaded backup is byte-identical before it is ever trusted (DB-111).
 */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const subtle = (globalThis.crypto as Crypto).subtle;
  const digest = await subtle.digest("SHA-256", bytes as unknown as ArrayBuffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function blobToBytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}
