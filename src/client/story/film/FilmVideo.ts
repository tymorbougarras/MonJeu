import { assetUrl } from "@sovnation/shared/AssetUrls";
import { FILM_TRACK } from "../../sound/Sounds";
import { FILM } from "./FilmTimes";
import { type AudioTrack, readAac, type VideoPart, writeMp4 } from "./Mp4";

/**
 * The film as a file to keep and to send. A browser that can encode pictures
 * makes an MP4 of it faster than it plays; one that can only record films the
 * canvas while it plays; one that can do neither says so. The page never
 * stops: a picture at a time, then its turn to everything else.
 */

/** Its music, already encoded: a page can't make AAC. From film.mp3, by
 *  ffmpeg -i film.mp3 -c:a aac -b:a 128k -t 35 film.aac */
const FILM_AAC = FILM_TRACK.replace(/mp3$/, "aac");

/** From the finest to what any phone reads. */
const CODECS = ["avc1.640028", "avc1.4d0028", "avc1.42e028"];
/** Bits a second: under 10 MB in all, for the chats that count them. */
const BITRATE = 2_100_000;
/** Pictures between two that stand alone. */
const KEYS = 60;
/** Pictures the encoder may have waiting. */
const QUEUE = 6;

export interface FilmFile {
  blob: Blob;
  ext: "mp4" | "webm";
}

export interface FilmTaker {
  canvas: HTMLCanvasElement;
  /** Paints this second of the film on it. */
  draw: (second: number) => void;
  /** 0..1. */
  onProgress: (part: number) => void;
  signal: AbortSignal;
}

export type FilmWay = "encode" | "record";

/** How this browser can save the film; null when it can't. */
export async function filmWay(
  size: { width: number; height: number },
  canRecord = "MediaRecorder" in globalThis &&
    "captureStream" in HTMLCanvasElement.prototype,
): Promise<FilmWay | null> {
  if ((await encoderFor(size)) !== null) return "encode";
  return canRecord ? "record" : null;
}

async function encoderFor({
  width,
  height,
}: Pick<
  HTMLCanvasElement,
  "width" | "height"
>): Promise<VideoEncoderConfig | null> {
  // Only a page over https has it.
  if (!("VideoEncoder" in globalThis) || !("VideoFrame" in globalThis)) {
    return null;
  }
  for (const codec of CODECS) {
    const config: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate: BITRATE,
      framerate: FILM.fps,
      latencyMode: "quality",
      avc: { format: "avc" },
    };
    try {
      const { supported } = await VideoEncoder.isConfigSupported(config);
      if (supported === true) return config;
    } catch {
      // Not even the question.
    }
  }
  return null;
}

/** Saves it the best way there is; throws when there is none, or when it is
 *  called off. */
export async function takeFilm(taker: FilmTaker): Promise<FilmFile> {
  const config = await encoderFor(taker.canvas);
  if (config !== null) {
    try {
      return await encode(taker, config);
    } catch (e) {
      taker.signal.throwIfAborted();
      console.warn("film: no encoder after all", e);
    }
  }
  return record(taker);
}

/** Lets the page live. A timer would wait a second in a tab left behind. */
function breathe(): Promise<void> {
  return new Promise((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      done();
    };
    port2.postMessage(0);
  });
}

async function music(): Promise<AudioTrack | null> {
  try {
    const r = await fetch(assetUrl(FILM_AAC));
    if (!r.ok) throw new Error(String(r.status));
    return readAac(new Uint8Array(await r.arrayBuffer()), FILM.length);
  } catch (e) {
    console.warn("film: saved without its music", e);
    return null;
  }
}

const NCLX: Record<string, number> = {
  bt709: 1,
  "iec61966-2-1": 13,
  smpte170m: 6,
  bt470bg: 5,
  rgb: 0,
};

async function encode(
  { canvas, draw, onProgress, signal }: FilmTaker,
  config: VideoEncoderConfig,
): Promise<FilmFile> {
  const sound = await music();
  const parts: VideoPart[] = [];
  let setup: Uint8Array | null = null;
  let color: VideoColorSpaceInit | undefined;
  let failed: unknown = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      parts.push({ data, at: chunk.timestamp, key: chunk.type === "key" });
      const own = meta?.decoderConfig;
      if (own?.description === undefined) return;
      const d = own.description;
      setup = ArrayBuffer.isView(d)
        ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice()
        : new Uint8Array(d as ArrayBuffer).slice();
      color = own.colorSpace;
    },
    error: (e) => (failed = e),
  });
  try {
    encoder.configure(config);
    const many = FILM.length * FILM.fps;
    for (let i = 0; i < many; i++) {
      draw(i / FILM.fps);
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round((i * 1e6) / FILM.fps),
        duration: Math.round(1e6 / FILM.fps),
      });
      encoder.encode(frame, { keyFrame: i % KEYS === 0 });
      frame.close();
      onProgress((i + 1) / many);
      do {
        await breathe();
        signal.throwIfAborted();
        if (failed !== null) throw failed;
      } while (encoder.encodeQueueSize > QUEUE);
    }
    await encoder.flush();
    if (failed !== null) throw failed;
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
  if (setup === null || parts.length === 0) throw new Error("no pictures");
  const file = writeMp4(
    {
      width: canvas.width,
      height: canvas.height,
      fps: FILM.fps,
      setup,
      parts,
      color: colorOf(color),
    },
    sound,
    FILM.length,
  );
  const blob = new Blob([file as BlobPart], { type: "video/mp4" });
  return { blob, ext: "mp4" };
}

function colorOf(c: VideoColorSpaceInit | undefined) {
  if (c?.primaries == null || c.transfer == null || c.matrix == null) {
    return undefined;
  }
  return {
    primaries: NCLX[c.primaries] ?? 2,
    transfer: NCLX[c.transfer] ?? 2,
    matrix: NCLX[c.matrix] ?? 2,
    full: c.fullRange === true,
  };
}

const RECORDED = [
  ["video/mp4;codecs=avc1.640028,mp4a.40.2", "mp4"],
  ["video/mp4", "mp4"],
  ["video/webm;codecs=vp9,opus", "webm"],
  ["video/webm;codecs=vp8,opus", "webm"],
  ["video/webm", "webm"],
] as const;

/** Films the canvas while it plays: as long as the film. */
async function record({
  canvas,
  draw,
  onProgress,
  signal,
}: FilmTaker): Promise<FilmFile> {
  if (!("MediaRecorder" in globalThis) || !("captureStream" in canvas)) {
    throw new Error("this browser records no video");
  }
  const found = RECORDED.find(([type]) => MediaRecorder.isTypeSupported(type));
  if (found === undefined) throw new Error("no video type");
  const [mimeType, ext] = found;
  const stream = canvas.captureStream(FILM.fps);
  const ctx = new AudioContext();
  let source: AudioBufferSourceNode | null = null;
  try {
    const r = await fetch(assetUrl(FILM_TRACK));
    source = ctx.createBufferSource();
    source.buffer = await ctx.decodeAudioData(await r.arrayBuffer());
    const out = ctx.createMediaStreamDestination();
    source.connect(out);
    for (const t of out.stream.getAudioTracks()) stream.addTrack(t);
    await ctx.resume();
  } catch (e) {
    source = null;
    console.warn("film: recorded without its music", e);
  }
  const chunks: Blob[] = [];
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: BITRATE * 1.6,
  });
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  const stopped = new Promise<void>((done, fail) => {
    recorder.onstop = () => done();
    recorder.onerror = () => fail(new Error("the recording stopped"));
  });
  try {
    draw(0);
    recorder.start(1000);
    source?.start();
    const start = performance.now();
    for (let t = 0; t < FILM.length;) {
      await new Promise((next) => setTimeout(next, 1000 / FILM.fps));
      signal.throwIfAborted();
      t = Math.min(FILM.length, (performance.now() - start) / 1000);
      draw(t);
      onProgress(t / FILM.length);
    }
  } finally {
    if (recorder.state !== "inactive") recorder.stop();
    for (const t of stream.getTracks()) t.stop();
    source?.disconnect();
    void ctx.close();
  }
  await stopped;
  return { blob: new Blob(chunks, { type: mimeType }), ext };
}
