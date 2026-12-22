import fs from "fs";
import { readAac, writeMp4 } from "../../../../src/client/story/film/Mp4";

const music = new Uint8Array(
  fs.readFileSync("resources/sounds/sov/music/film.aac"),
);

/** Where each box of these kinds begins, and how long it is. */
function boxes(file: Uint8Array) {
  const found: { kind: string; at: number; size: number }[] = [];
  const inside = new Set("moov trak mdia minf stbl edts".split(" "));
  const view = new DataView(file.buffer, file.byteOffset, file.length);
  const read = (from: number, to: number) => {
    for (let at = from; at < to;) {
      const size = view.getUint32(at);
      const kind = String.fromCharCode(...file.subarray(at + 4, at + 8));
      expect(size).toBeGreaterThanOrEqual(8);
      found.push({ kind, at, size });
      if (inside.has(kind)) read(at + 8, at + size);
      at += size;
      expect(at).toBeLessThanOrEqual(to);
    }
  };
  read(0, file.length);
  return { found, view };
}

const picture = (n: number, at = n) => ({
  data: Uint8Array.of(0, 0, 0, 1, n, n, n),
  at: (at * 1e6) / 30,
  key: n % 30 === 0,
});
const film = (parts = Array.from({ length: 60 }, (_, n) => picture(n))) => ({
  width: 1920,
  height: 1080,
  fps: 30,
  setup: Uint8Array.of(1, 100, 0, 40),
  parts,
});

describe("the video file of the film", () => {
  it("reads the film's own music, as long as the film", () => {
    const { rate, channels, frames, setup } = readAac(music, 35);
    expect([rate, channels, setup.length]).toEqual([44100, 2, 2]);
    expect((frames.length * 1024) / rate).toBeGreaterThan(34.9);
    expect(readAac(music, 2).frames.length).toBeLessThan(100);
    expect(() => readAac(new Uint8Array(200), 5)).toThrow(/no AAC/);
  });

  it("puts the index first, and every picture where it says", () => {
    const file = writeMp4(film(), readAac(music, 2), 2);
    const { found, view } = boxes(file);
    expect(
      found.filter((b) => "ftyp moov mdat".includes(b.kind)).map((b) => b.kind),
    ).toEqual(["ftyp", "moov", "mdat"]);
    const mdat = found.find((b) => b.kind === "mdat")!;
    const tables = found.filter((b) => b.kind === "stco");
    expect(tables).toHaveLength(2);
    // The first picture of each second.
    const many = view.getUint32(tables[0].at + 12);
    expect(many).toBe(2);
    for (let i = 0; i < many; i++) {
      const at = view.getUint32(tables[0].at + 16 + i * 4);
      expect(at).toBeGreaterThan(mdat.at);
      expect([...file.subarray(at, at + 7)]).toEqual([
        0,
        0,
        0,
        1,
        i * 30,
        i * 30,
        i * 30,
      ]);
    }
    const keys = found.find((b) => b.kind === "stss")!;
    expect(view.getUint32(keys.at + 12)).toBe(2);
  });

  it("says in which order pictures that wait for one another are shown", () => {
    const shown = [0, 3, 1, 2, 4, 5];
    const { found } = boxes(
      writeMp4(film(shown.map((at, n) => picture(n, at))), null, 0.2),
    );
    expect(found.some((b) => b.kind === "ctts")).toBe(true);
    expect(found.filter((b) => b.kind === "trak")).toHaveLength(1);
    expect(
      boxes(writeMp4(film(), null, 2)).found.some((b) => b.kind === "ctts"),
    ).toBe(false);
  });
});
