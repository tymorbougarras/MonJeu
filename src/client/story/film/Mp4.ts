/**
 * Puts a film together as an MP4 file any phone, computer or chat can play:
 * H.264 pictures from the browser's own encoder, and AAC sound already
 * encoded. The index comes first, so that it plays while it downloads.
 */

export interface VideoPart {
  data: Uint8Array;
  /** Microseconds. */
  at: number;
  key: boolean;
}

export interface VideoTrack {
  width: number;
  height: number;
  fps: number;
  /** avcC, as the encoder describes itself. */
  setup: Uint8Array;
  parts: readonly VideoPart[];
  /** ISO 23001-8 numbers: primaries, transfer, matrix, whether full range. */
  color?: {
    primaries: number;
    transfer: number;
    matrix: number;
    full: boolean;
  };
}

export interface AudioTrack {
  rate: number;
  channels: number;
  /** AudioSpecificConfig. */
  setup: Uint8Array;
  /** 1024 samples each. */
  frames: readonly Uint8Array[];
}

/** Samples of an AAC frame; an encoder begins with one of them empty. */
const AAC_FRAME = 1024;
const VIDEO_SCALE = 90000;
const RATES = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025,
  8000,
];

/** The frames of an .aac file (ADTS), no longer than `seconds`. */
export function readAac(file: Uint8Array, seconds: number): AudioTrack {
  const frames: Uint8Array[] = [];
  let rate = 0;
  let channels = 0;
  let setup = new Uint8Array(2);
  let at = 0;
  while (at + 7 <= file.length) {
    if (file[at] !== 0xff || (file[at + 1] & 0xf6) !== 0xf0) {
      throw new RangeError(`no AAC frame at ${at}`);
    }
    const head = (file[at + 1] & 1) === 1 ? 7 : 9;
    const profile = (file[at + 2] >> 6) + 1;
    const index = (file[at + 2] >> 2) & 15;
    const long =
      ((file[at + 3] & 3) << 11) | (file[at + 4] << 3) | (file[at + 5] >> 5);
    if (long <= head || at + long > file.length) break;
    if (frames.length === 0) {
      rate = RATES[index];
      channels = ((file[at + 2] & 1) << 2) | (file[at + 3] >> 6);
      setup = new Uint8Array([
        (profile << 3) | (index >> 1),
        ((index & 1) << 7) | (channels << 3),
      ]);
    }
    frames.push(file.subarray(at + head, at + long));
    at += long;
    if (((frames.length - 1) * AAC_FRAME) / rate >= seconds) break;
  }
  if (frames.length === 0) throw new RangeError("no AAC in it");
  return { rate, channels, setup, frames };
}

type Bytes = Uint8Array | number[];
const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const u32 = (n: number) => [
  (n >>> 24) & 255,
  (n >>> 16) & 255,
  (n >>> 8) & 255,
  n & 255,
];
const text = (s: string) => [...s].map((c) => c.charCodeAt(0));

function joined(parts: readonly Bytes[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function box(kind: string, ...inside: Bytes[]): Uint8Array {
  const size = inside.reduce((n, p) => n + p.length, 8);
  return joined([u32(size), text(kind), ...inside]);
}
/** With a version and flags. */
const full = (kind: string, version: number, flags: number, ...in_: Bytes[]) =>
  box(kind, [version, ...u32(flags).slice(1)], ...in_);

const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32);
const zeros = (n: number) => new Array<number>(n).fill(0);

/** A track's samples: how long, how heavy, where their chunks begin. */
interface Samples {
  scale: number;
  /** What the edit shows, in `scale`: from where, and the film's length. */
  skips: number;
  /** How long each lasts. */
  step: number;
  sizes: number[];
  /** Samples in each chunk. */
  chunks: number[];
  keys: number[] | null;
  /** How much later than it is read each is shown. */
  waits: number[] | null;
}

/** The runs of equal values: [how many, value]… */
function runs(values: readonly number[]): number[][] {
  const out: number[][] = [];
  for (const v of values) {
    const last = out[out.length - 1];
    if (last !== undefined && last[1] === v) last[0]++;
    else out.push([1, v]);
  }
  return out;
}

function table(s: Samples, entry: Uint8Array, offsets: number[]): Uint8Array {
  const list = (kind: string, rows: number[][]) =>
    full(kind, 0, 0, u32(rows.length), rows.flat().flatMap(u32));
  const perChunk: number[][] = [];
  s.chunks.forEach((n, i) => {
    if (i === 0 || n !== s.chunks[i - 1]) perChunk.push([i + 1, n, 1]);
  });
  const inside = [
    full("stsd", 0, 0, u32(1), entry),
    list("stts", [[s.sizes.length, s.step]]),
  ];
  if (s.waits !== null) inside.push(list("ctts", runs(s.waits)));
  if (s.keys !== null) {
    inside.push(
      list(
        "stss",
        s.keys.map((k) => [k + 1]),
      ),
    );
  }
  inside.push(
    list("stsc", perChunk),
    full("stsz", 0, 0, u32(0), u32(s.sizes.length), s.sizes.flatMap(u32)),
    list(
      "stco",
      offsets.map((o) => [o]),
    ),
  );
  return box("stbl", ...inside);
}

/** Milliseconds, the clock of the whole film. */
const MOVIE_SCALE = 1000;

function track(
  id: number,
  s: Samples,
  entry: Uint8Array,
  offsets: number[],
  seconds: number,
  size: { w: number; h: number } | null,
): Uint8Array {
  const long = Math.round(seconds * MOVIE_SCALE);
  const isVideo = size !== null;
  const name = isVideo ? "vide" : "soun";
  return box(
    "trak",
    full(
      "tkhd",
      0,
      3,
      zeros(8),
      u32(id),
      zeros(4),
      u32(long),
      zeros(12),
      u16(isVideo ? 0 : 0x100),
      zeros(2),
      MATRIX,
      u32((size?.w ?? 0) << 16),
      u32((size?.h ?? 0) << 16),
    ),
    box(
      "edts",
      full("elst", 0, 0, u32(1), u32(long), u32(s.skips), u32(0x10000)),
    ),
    box(
      "mdia",
      full(
        "mdhd",
        0,
        0,
        zeros(8),
        u32(s.scale),
        u32(s.sizes.length * s.step),
        u16(0x55c4),
        zeros(2),
      ),
      full("hdlr", 0, 0, zeros(4), text(name), zeros(12), text("SovNation\0")),
      box(
        "minf",
        isVideo ? full("vmhd", 0, 1, zeros(8)) : full("smhd", 0, 0, zeros(4)),
        box("dinf", full("dref", 0, 0, u32(1), full("url ", 0, 1))),
        table(s, entry, offsets),
      ),
    ),
  );
}

function videoEntry({ width, height, setup, color }: VideoTrack): Uint8Array {
  return box(
    "avc1",
    zeros(6),
    u16(1),
    zeros(16),
    u16(width),
    u16(height),
    u32(0x480000),
    u32(0x480000),
    zeros(4),
    u16(1),
    zeros(32),
    u16(24),
    u16(0xffff),
    box("avcC", setup),
    ...(color === undefined
      ? []
      : [
          box(
            "colr",
            text("nclx"),
            u16(color.primaries),
            u16(color.transfer),
            u16(color.matrix),
            [color.full ? 128 : 0],
          ),
        ]),
  );
}

function audioEntry({ rate, channels, setup }: AudioTrack): Uint8Array {
  const part = (tag: number, ...inside: Bytes[]) => {
    const body = joined(inside);
    return joined([[tag, body.length], body]);
  };
  return box(
    "mp4a",
    zeros(6),
    u16(1),
    zeros(8),
    u16(channels),
    u16(16),
    zeros(4),
    u32(rate << 16),
    full(
      "esds",
      0,
      0,
      part(
        3,
        u16(2),
        [0],
        part(
          4,
          [0x40, 0x15],
          zeros(3),
          u32(128000),
          u32(128000),
          part(5, setup),
        ),
        part(6, [2]),
      ),
    ),
  );
}

/** The whole file, `seconds` long. */
export function writeMp4(
  video: VideoTrack,
  audio: AudioTrack | null,
  seconds: number,
): Uint8Array {
  const step = VIDEO_SCALE / video.fps;
  // They come in the order they are read; some may be shown after the next.
  const shown = video.parts.map((p) => Math.round((p.at / 1e6) * VIDEO_SCALE));
  const early = shown.map((at, i) => at - i * step);
  const most = Math.max(0, ...early.map((e) => -e));
  const waits = early.map((e) => Math.round(e + most));
  const isInOrder = waits.every((w) => w === 0);
  /** A second of pictures, a second of sound, and so on. */
  const shares = (many: number, each: number) => {
    const out: number[] = [];
    for (let left = many; left > 0; left -= each) {
      out.push(Math.min(left, each));
    }
    return out;
  };
  const pictures: Samples = {
    scale: VIDEO_SCALE,
    skips: Math.round(most),
    step,
    sizes: video.parts.map((p) => p.data.length),
    chunks: shares(video.parts.length, video.fps),
    keys: video.parts.flatMap((p, i) => (p.key ? [i] : [])),
    waits: isInOrder ? null : waits,
  };
  const sound: Samples | null =
    audio === null
      ? null
      : {
          scale: audio.rate,
          skips: AAC_FRAME,
          step: AAC_FRAME,
          sizes: audio.frames.map((f) => f.length),
          chunks: shares(
            audio.frames.length,
            Math.round(audio.rate / AAC_FRAME),
          ),
          keys: null,
          waits: null,
        };

  const order: Uint8Array[] = [];
  const at = { pictures: [] as number[], sound: [] as number[] };
  let size = 0;
  let [p, a] = [0, 0];
  const put = (data: Uint8Array) => {
    order.push(data);
    size += data.length;
  };
  const turns = Math.max(pictures.chunks.length, sound?.chunks.length ?? 0);
  for (let i = 0; i < turns; i++) {
    if (i < pictures.chunks.length) {
      at.pictures.push(size);
      for (let k = 0; k < pictures.chunks[i]; k++) put(video.parts[p++].data);
    }
    if (sound !== null && audio !== null && i < sound.chunks.length) {
      at.sound.push(size);
      for (let k = 0; k < sound.chunks[i]; k++) put(audio.frames[a++]);
    }
  }

  const kind = box(
    "ftyp",
    text("isom"),
    u32(512),
    text("isom"),
    text("iso2"),
    text("avc1"),
    text("mp41"),
  );
  const index = (from: number) => {
    const move = (offsets: number[]) => offsets.map((o) => o + from);
    const tracks = [
      track(1, pictures, videoEntry(video), move(at.pictures), seconds, {
        w: video.width,
        h: video.height,
      }),
    ];
    if (sound !== null && audio !== null) {
      tracks.push(
        track(2, sound, audioEntry(audio), move(at.sound), seconds, null),
      );
    }
    return box(
      "moov",
      full(
        "mvhd",
        0,
        0,
        zeros(8),
        u32(MOVIE_SCALE),
        u32(Math.round(seconds * MOVIE_SCALE)),
        u32(0x10000),
        u16(0x100),
        zeros(10),
        MATRIX,
        zeros(24),
        u32(3),
      ),
      ...tracks,
    );
  };
  // The index has the same size wherever the rest begins.
  const from = kind.length + index(0).length + 8;
  return joined([kind, index(from), u32(size + 8), text("mdat"), ...order]);
}
