/**
 * Escritor de ZIP sin compresión (método store).
 * Los JPEG y los Opus ya están comprimidos, así que comprimir otra vez solo
 * gastaría CPU y batería. Sin dependencias externas.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32Update(crc, bytes) {
  let c = crc >>> 0;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return c >>> 0;
}

export function crc32(bytes) {
  return (crc32Update(0xffffffff, bytes) ^ 0xffffffff) >>> 0;
}

async function blobCrc32(blob) {
  if (typeof blob.stream === 'function') {
    const reader = blob.stream().getReader();
    let crc = 0xffffffff;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength) {
        const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
        crc = crc32Update(crc, chunk);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  }
  return crc32(new Uint8Array(await blob.arrayBuffer()));
}

export function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  return { dosDate: dosDate & 0xffff, dosTime: dosTime & 0xffff };
}

async function toEntryPayload(data) {
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    return { payload: data, size: data.size, crc: await blobCrc32(data) };
  }
  let bytes;
  if (data instanceof Uint8Array) bytes = data;
  else if (data instanceof ArrayBuffer) bytes = new Uint8Array(data);
  else bytes = new TextEncoder().encode(typeof data === 'string' ? data : String(data));
  return { payload: bytes, size: bytes.length, crc: crc32(bytes) };
}

export class ZipWriter {
  constructor() {
    this.entries = [];
    this.date = new Date();
  }

  async add(name, data) {
    const { payload, size, crc } = await toEntryPayload(data);
    const { dosDate, dosTime } = dosDateTime(this.date);
    this.entries.push({ name, payload, size, crc, dosDate, dosTime });
  }

  get size() {
    return this.entries.reduce((n, e) => n + e.size, 0);
  }

  build() {
    const encoder = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;

    for (const entry of this.entries) {
      const nameBytes = encoder.encode(entry.name);
      const header = new Uint8Array(30 + nameBytes.length);
      const view = new DataView(header.buffer);
      view.setUint32(0, 0x04034b50, true);
      view.setUint16(4, 20, true);
      view.setUint16(6, 0x0800, true); // nombres UTF-8
      view.setUint16(8, 0, true); // método store
      view.setUint16(10, entry.dosTime, true);
      view.setUint16(12, entry.dosDate, true);
      view.setUint32(14, entry.crc, true);
      view.setUint32(18, entry.size, true);
      view.setUint32(22, entry.size, true);
      view.setUint16(26, nameBytes.length, true);
      view.setUint16(28, 0, true);
      header.set(nameBytes, 30);

      parts.push(header, entry.payload);
      central.push({ nameBytes, crc: entry.crc, size: entry.size, dosDate: entry.dosDate, dosTime: entry.dosTime, offset });
      offset += header.length + entry.size;
    }

    let centralSize = 0;
    const centralParts = [];
    for (const entry of central) {
      const header = new Uint8Array(46 + entry.nameBytes.length);
      const view = new DataView(header.buffer);
      view.setUint32(0, 0x02014b50, true);
      view.setUint16(4, 20, true);
      view.setUint16(6, 20, true);
      view.setUint16(8, 0x0800, true);
      view.setUint16(10, 0, true);
      view.setUint16(12, entry.dosTime, true);
      view.setUint16(14, entry.dosDate, true);
      view.setUint32(16, entry.crc, true);
      view.setUint32(20, entry.size, true);
      view.setUint32(24, entry.size, true);
      view.setUint16(28, entry.nameBytes.length, true);
      view.setUint16(30, 0, true);
      view.setUint16(32, 0, true);
      view.setUint16(34, 0, true);
      view.setUint16(36, 0, true);
      view.setUint32(38, 0, true);
      view.setUint32(42, entry.offset, true);
      header.set(entry.nameBytes, 46);
      centralParts.push(header);
      centralSize += header.length;
    }

    const end = new Uint8Array(22);
    const view = new DataView(end.buffer);
    view.setUint32(0, 0x06054b50, true);
    view.setUint16(4, 0, true);
    view.setUint16(6, 0, true);
    view.setUint16(8, this.entries.length, true);
    view.setUint16(10, this.entries.length, true);
    view.setUint32(12, centralSize, true);
    view.setUint32(16, offset, true);
    view.setUint16(20, 0, true);

    return new Blob([...parts, ...centralParts, end], { type: 'application/zip' });
  }
}
