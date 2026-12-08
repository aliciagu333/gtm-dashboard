/**
 * A small store-only .zip writer (D562): no compression, CRC-32 per file, no dependency. Each file
 * is written to the sink as soon as it is added, so a large export streams table by table; the
 * central directory is written at the end. Names are ASCII; sizes stay under 4 GB (no ZIP64).
 */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32Update(crc: number, b: Uint8Array): number {
  let c = crc ^ 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ByteSink {
  write(bytes: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

interface Entry {
  name: Uint8Array;
  crc: number;
  size: number;
  offset: number;
}

const le16 = (v: DataView, o: number, x: number) => v.setUint16(o, x, true);
const le32 = (v: DataView, o: number, x: number) => v.setUint32(o, x >>> 0, true);

/** DOS date/time for 1980-01-01 00:00 (a fixed stamp keeps identical exports byte-identical). */
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

export class ZipWriter {
  private entries: Entry[] = [];
  private offset = 0;
  constructor(private sink: ByteSink) {}

  private async put(b: Uint8Array): Promise<void> {
    if (b.length === 0) return;
    await this.sink.write(b);
    this.offset += b.length;
  }

  /**
   * Adds one file whose content arrives in pieces. Each piece goes to the sink at once; the CRC and
   * sizes follow in a data descriptor (flag bit 3), so a table is never held whole in memory.
   */
  async addFile(name: string, pieces: AsyncIterable<Uint8Array> | Iterable<Uint8Array>): Promise<void> {
    const nameBytes = new TextEncoder().encode(name);
    const h = new Uint8Array(30 + nameBytes.length);
    const v = new DataView(h.buffer);
    le32(v, 0, 0x04034b50);
    le16(v, 4, 20);
    le16(v, 6, 0x0808);
    le16(v, 8, 0);
    le16(v, 10, DOS_TIME);
    le16(v, 12, DOS_DATE);
    le16(v, 26, nameBytes.length);
    h.set(nameBytes, 30);
    const offset = this.offset;
    await this.put(h);
    let crc = 0;
    let size = 0;
    for await (const p of pieces as AsyncIterable<Uint8Array>) {
      crc = crc32Update(crc, p);
      size += p.length;
      await this.put(p);
    }
    const d = new Uint8Array(16);
    const dv = new DataView(d.buffer);
    le32(dv, 0, 0x08074b50);
    le32(dv, 4, crc);
    le32(dv, 8, size);
    le32(dv, 12, size);
    await this.put(d);
    this.entries.push({ name: nameBytes, crc, size, offset });
  }

  async finish(): Promise<void> {
    const start = this.offset;
    for (const e of this.entries) {
      const c = new Uint8Array(46 + e.name.length);
      const v = new DataView(c.buffer);
      le32(v, 0, 0x02014b50);
      le16(v, 4, 20);
      le16(v, 6, 20);
      le16(v, 8, 0x0808);
      le16(v, 10, 0);
      le16(v, 12, DOS_TIME);
      le16(v, 14, DOS_DATE);
      le32(v, 16, e.crc);
      le32(v, 20, e.size);
      le32(v, 24, e.size);
      le16(v, 28, e.name.length);
      le32(v, 42, e.offset);
      c.set(e.name, 46);
      await this.put(c);
    }
    const end = new Uint8Array(22);
    const v = new DataView(end.buffer);
    le32(v, 0, 0x06054b50);
    le16(v, 8, this.entries.length);
    le16(v, 10, this.entries.length);
    le32(v, 12, this.offset - start);
    le32(v, 16, start);
    await this.put(end);
    await this.sink.close();
  }
}
