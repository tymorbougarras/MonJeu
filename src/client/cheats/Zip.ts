/**
 * Just enough of the zip format for the test panel's bug reports: writes
 * files as they are (a save is compressed already, so are pictures), reads
 * those and what a computer has zipped again.
 */

export interface ZipFile {
  name: string;
  bytes: Uint8Array;
}

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
/** Names are UTF-8. */
const UTF8 = 0x0800;
const LOCAL_SIZE = 30;
const CENTRAL_SIZE = 46;
const END_SIZE = 22;

export function writeZip(files: readonly ZipFile[], at: Date): Uint8Array {
  const names = files.map((f) => new TextEncoder().encode(f.name));
  const body = files.reduce(
    (n, f, i) => n + LOCAL_SIZE + names[i].length + f.bytes.length,
    0,
  );
  const index = names.reduce((n, name) => n + CENTRAL_SIZE + name.length, 0);
  const out = new Uint8Array(body + index + END_SIZE);
  const view = new DataView(out.buffer);
  const time =
    (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1);
  const date =
    (Math.max(0, at.getFullYear() - 1980) << 9) |
    ((at.getMonth() + 1) << 5) |
    at.getDate();
  let here = 0;
  let there = body;
  files.forEach((f, i) => {
    // What both headers say of a file, in the same order.
    const same = (o: number) => {
      view.setUint16(o, 20, true);
      view.setUint16(o + 2, UTF8, true);
      view.setUint16(o + 6, time, true);
      view.setUint16(o + 8, date, true);
      view.setUint32(o + 10, crc32(f.bytes), true);
      view.setUint32(o + 14, f.bytes.length, true);
      view.setUint32(o + 18, f.bytes.length, true);
      view.setUint16(o + 22, names[i].length, true);
    };
    view.setUint32(there, CENTRAL, true);
    view.setUint16(there + 4, 20, true);
    same(there + 6);
    view.setUint32(there + 42, here, true);
    out.set(names[i], there + CENTRAL_SIZE);
    there += CENTRAL_SIZE + names[i].length;

    view.setUint32(here, LOCAL, true);
    same(here + 4);
    out.set(names[i], here + LOCAL_SIZE);
    out.set(f.bytes, here + LOCAL_SIZE + names[i].length);
    here += LOCAL_SIZE + names[i].length + f.bytes.length;
  });
  view.setUint32(there, END, true);
  view.setUint16(there + 8, files.length, true);
  view.setUint16(there + 10, files.length, true);
  view.setUint32(there + 12, index, true);
  view.setUint32(there + 16, body, true);
  return out;
}

/** Throws on what is no zip file. */
export async function readZip(bytes: Uint8Array): Promise<ZipFile[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record is last, but for a comment.
  let end = bytes.length - END_SIZE;
  while (end >= 0 && view.getUint32(end, true) !== END) end--;
  if (end < 0) throw new Error("not a zip file");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files: ZipFile[] = [];
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== CENTRAL)
      throw new Error("broken zip file");
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(
      bytes.subarray(at + CENTRAL_SIZE, at + CENTRAL_SIZE + nameLength),
    );
    const from =
      local +
      LOCAL_SIZE +
      view.getUint16(local + 26, true) +
      view.getUint16(local + 28, true);
    const data = bytes.subarray(from, from + size);
    if (method === 0) files.push({ name, bytes: data.slice() });
    else if (method === 8) files.push({ name, bytes: await inflate(data) });
    at +=
      CENTRAL_SIZE +
      nameLength +
      view.getUint16(at + 30, true) +
      view.getUint16(at + 32, true);
  }
  return files;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const out = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(out).arrayBuffer());
}

let table: Uint32Array | null = null;

export function crc32(bytes: Uint8Array): number {
  if (table === null) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
  }
  let crc = 0xffffffff;
  for (const b of bytes) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
