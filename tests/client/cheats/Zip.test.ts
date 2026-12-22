import { Blob as NodeBlob } from "node:buffer";
import * as streamWeb from "node:stream/web";
import { deflateRawSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  crc32,
  readZip,
  writeZip,
  type ZipFile,
} from "../../../src/client/cheats/Zip";

const bytes = (text: string) => new TextEncoder().encode(text);
const FILES: ZipFile[] = [
  { name: "note.txt", bytes: bytes("Le port ne tire plus.\n") },
  { name: "dossier/été.sovsave", bytes: new Uint8Array(70_000).fill(7) },
  { name: "vide.txt", bytes: new Uint8Array(0) },
];
const AT = new Date(2026, 11, 22, 8, 12, 30);

describe("the bug report's zip file", () => {
  // jsdom has none of these.
  beforeAll(() => {
    vi.stubGlobal("DecompressionStream", streamWeb.DecompressionStream);
    vi.stubGlobal("Blob", NodeBlob);
  });
  afterAll(() => vi.unstubAllGlobals());

  it("computes the checksum every zip reader expects", () => {
    // The standard check value of CRC-32.
    expect(crc32(bytes("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
  });

  it("gives back the files it was given, names with accents included", async () => {
    const back = await readZip(writeZip(FILES, AT));
    expect(back.map((f) => f.name)).toEqual(FILES.map((f) => f.name));
    back.forEach((f, i) => expect(f.bytes).toEqual(FILES[i].bytes));
  });

  it("carries the date in the zip format", () => {
    const view = new DataView(writeZip(FILES, AT).buffer);
    const [time, date] = [view.getUint16(10, true), view.getUint16(12, true)];
    expect([time >> 11, (time >> 5) & 63, (time & 31) * 2]).toEqual([
      8, 12, 30,
    ]);
    expect([(date >> 9) + 1980, (date >> 5) & 15, date & 31]).toEqual([
      2026, 12, 22,
    ]);
  });

  it("reads a file that a computer has compressed again", async () => {
    // One file, stored: its bytes are swapped for compressed ones.
    const text = "partie ".repeat(400);
    const small = new Uint8Array(deflateRawSync(bytes(text)));
    const zip = writeZip([{ name: "a.txt", bytes: small }], AT);
    const view = new DataView(zip.buffer);
    const central = 30 + "a.txt".length + small.length;
    view.setUint16(8, 8, true);
    view.setUint16(central + 10, 8, true);
    const [file] = await readZip(zip);
    expect(new TextDecoder().decode(file.bytes)).toBe(text);
  });

  it("reads past a comment left at the end", async () => {
    const zip = writeZip(FILES, AT);
    const longer = new Uint8Array(zip.length + 40);
    longer.set(zip);
    expect(await readZip(longer)).toHaveLength(FILES.length);
  });

  it("refuses what is no zip file", async () => {
    await expect(
      readZip(bytes("PK but nothing of a zip file")),
    ).rejects.toThrow("not a zip file");
  });
});
