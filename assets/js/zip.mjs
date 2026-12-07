/* PhotoMint — minimal ZIP writer (STORE method, no compression).
   Pure logic: no DOM, no dependencies. Photo exports are already
   compressed formats (PNG/JPEG/WebP), so storing them uncompressed
   in the archive loses almost nothing and keeps the writer tiny and
   fully testable in Node (tests/batch.test.mjs). */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

const encoder = new TextEncoder();

/* entries: [{ name: string, data: Uint8Array }] → one Uint8Array
   holding a complete, standards-readable .zip file. */
export function createZip(entries) {
  const chunks = [];
  const central = [];
  let offset = 0;
  const push = (u8) => { chunks.push(u8); offset += u8.length; };

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);          // local file header
    local.setUint16(4, 20, true);                  // version needed
    local.setUint16(6, 0x0800, true);              // UTF-8 filename flag
    local.setUint16(8, 0, true);                   // method: store
    local.setUint16(10, 0, true);                  // mod time
    local.setUint16(12, 0x21, true);               // mod date (1980-01-01)
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true);                  // extra length
    const localOffset = offset;
    push(new Uint8Array(local.buffer)); push(nameBytes); push(data);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);             // central directory
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(12, 0, true);
    cd.setUint16(14, 0x21, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, data.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, nameBytes.length, true);
    cd.setUint32(42, localOffset, true);
    central.push({ header: new Uint8Array(cd.buffer), nameBytes });
  }

  const cdStart = offset;
  for (const c of central) { push(c.header); push(c.nameBytes); }
  const cdSize = offset - cdStart;

  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);              // end of central dir
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, cdStart, true);
  push(new Uint8Array(end.buffer));

  const out = new Uint8Array(offset);
  let pos = 0;
  for (const chunk of chunks) { out.set(chunk, pos); pos += chunk.length; }
  return out;
}
