import { OVER } from "../film/FilmPainter";
import { rgbOf, type Shot } from "./PageBlocks";

/**
 * A map as a press of a hundred years ago prints it: one black, one red, the
 * paper, and no other colour. The sea is lines that thin out away from the
 * coast, the land is dots, borders are drawn, the player's country is in red.
 */

export interface Inks {
  paper: string;
  ink: string;
  red: string;
}

const BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36,
  14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23,
  61, 29, 53, 21,
].map((n) => (n + 0.5) / 64);
/** Rows between two lines of the sea, and how far from the coast they go. */
const LINES = 3;
const SHORE = 26;
/** What is left of them in the open sea. */
const SWELL = 0.07;
/** Pixels of a country that is only a few across. */
const TINY = 70;

/** Steps from each pixel of the sea to the land, up to SHORE. */
function fromTheCoast(sea: Uint8Array, w: number): Uint8Array {
  const far = new Uint8Array(sea.length).fill(SHORE);
  let edge: number[] = [];
  for (let i = 0; i < sea.length; i++) {
    if (sea[i] === 0) {
      far[i] = 0;
      edge.push(i);
    }
  }
  for (let d = 1; d < SHORE && edge.length > 0; d++) {
    const next: number[] = [];
    for (const i of edge) {
      const x = i % w;
      for (const j of [
        x > 0 ? i - 1 : -1,
        x < w - 1 ? i + 1 : -1,
        i - w,
        i + w,
      ]) {
        if (j < 0 || j >= sea.length || far[j] <= d) continue;
        far[j] = d;
        next.push(j);
      }
    }
    edge = next;
  }
  return far;
}

/** Whether a country is too small in the picture for a line around it. */
function tiny(owner: Uint16Array): (id: number) => boolean {
  const has = new Map<number, number>();
  for (const id of owner) has.set(id, (has.get(id) ?? 0) + 1);
  return (id) => id !== 0 && has.get(id)! < TINY;
}

/** The paper left bare around letters, to read them on any ground. */
function around(over: Uint8Array, w: number): Uint8Array {
  const bare = new Uint8Array(over.length);
  const R = 2;
  for (let i = 0; i < over.length; i++) {
    if (over[i] !== OVER.letter) continue;
    const x = i % w;
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = Math.max(-R, -x); dx <= Math.min(R, w - 1 - x); dx++) {
        if (Math.abs(dx) + Math.abs(dy) > R + 1) continue;
        const j = i + dy * w + dx;
        if (j >= 0 && j < bare.length) bare[j] = 1;
      }
    }
  }
  return bare;
}

export function engrave(shot: Shot, me: number, inks: Inks): void {
  const { canvas, sea, owner, over } = shot;
  const { width: w, height: h } = canvas;
  const pen = canvas.getContext("2d", { willReadFrequently: true })!;
  const image = pen.getImageData(0, 0, w, h);
  const { data } = image;
  const [paper, ink, red] = [inks.paper, inks.ink, inks.red].map(rgbOf);
  const coast = fromTheCoast(sea, w);
  const light = (i: number) =>
    (0.33 * data[i * 4] + 0.52 * data[i * 4 + 1] + 0.15 * data[i * 4 + 2]) /
    255;
  const isFine = shot.isWhole ? tiny(owner) : null;
  /** The coast, or a border, on this side. */
  const ends = (i: number, j: number) => {
    if (j < 0 || j >= sea.length) return false;
    if (sea[j] !== 0) return true;
    if (owner[j] === owner[i]) return false;
    // On the map of the world a border is one line, drawn on one side of it,
    // and a country of a few pixels has none.
    if (isFine === null || owner[i] === me) return true;
    return j > i && owner[j] !== me && !isFine(owner[i]) && !isFine(owner[j]);
  };
  const isBare = around(over, w);
  const out = new Uint8Array(w * h);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      const sieve = BAYER[(y & 7) * 8 + (x & 7)];
      const v = light(i);
      if (over[i] === OVER.letter) {
        out[i] = 1;
        continue;
      }
      if (isBare[i] !== 0) continue;
      if (over[i] === OVER.fire) {
        // Fire is red on white, smoke is black.
        const [r, b] = [data[i * 4], data[i * 4 + 2]];
        const isHot = r > 170 && r - b > 70;
        if (v * 1.12 < sieve) out[i] = isHot ? 2 : 1;
        continue;
      }
      if (sea[i] !== 0) {
        const d = coast[i];
        const part = Math.max(SWELL, (1 - d / SHORE) * 1.15);
        // Dashes: four pixels at a time, not in step from a line to the next.
        const dash = (x + (y / LINES) * 5) >> 2;
        if (y % LINES === 0 && part > BAYER[((y / LINES) & 7) * 8 + (dash & 7)])
          out[i] = 1;
        continue;
      }
      const isMine = me !== 0 && owner[i] === me;
      const isEdge =
        (x > 0 && ends(i, i - 1)) ||
        (x < w - 1 && ends(i, i + 1)) ||
        ends(i, i - w) ||
        ends(i, i + w);
      if (isEdge) {
        out[i] = isMine ? 2 : 1;
      } else if (isMine) {
        out[i] = v * 0.72 < sieve ? 2 : 0;
      } else {
        out[i] = 0.34 + v * 0.86 < sieve ? 1 : 0;
      }
    }
  }
  for (let i = 0; i < out.length; i++) {
    const c = [paper, ink, red][out[i]];
    data[i * 4] = c[0];
    data[i * 4 + 1] = c[1];
    data[i * 4 + 2] = c[2];
    data[i * 4 + 3] = 255;
  }
  pen.putImageData(image, 0, 0);
}
