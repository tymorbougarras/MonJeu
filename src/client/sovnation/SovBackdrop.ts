import { prefersReducedMotion } from "../utilities/ReducedMotion";
/**
 * SovNation's animated homepage background, drawn in pixels on a small canvas
 * that CSS scales up without smoothing.
 *
 * After MUN'int's site (munint.fr): an ink night, nearly black, with a
 * bordeaux glow in the bottom left corner and a violet one in the top right,
 * and a few faint white elements: a wireframe globe turning slowly in the
 * top right, a giant word drawn only in outline behind the page (CONQUER,
 * CONQUÉRIR in French, in the club's tall condensed capitals), grids of dots
 * that shimmer, and small line icons of a debate (scales, gavel, microphone,
 * flag, speech bubble). The flags band under the page is HTML (SovFooter).
 *
 * It pauses while a game runs (body.in-game) or the tab is hidden, and draws
 * a single still frame when Reduce motion is on.
 */

type RGB = readonly [number, number, number];

const INK: RGB = [12, 8, 18];
const INK_HI: RGB = [17, 11, 25];
const WINE: RGB = [40, 9, 21];
const WINE_HI: RGB = [62, 13, 30];
const VIOLET: RGB = [28, 13, 48];
const VIOLET_HI: RGB = [43, 19, 72];
// "White at low opacity" over the night, as on the club's pages.
const LINE_BACK: RGB = [32, 25, 42];
const LINE: RGB = [66, 56, 80];
/** The giant word behind the page, barely above the night. */
const WORD: RGB = [36, 28, 47];
const DOT: RGB = [40, 31, 50];
const DOT_HI: RGB = [84, 72, 96];
const ICON: RGB = [54, 45, 66];

// 4×4 Bayer matrix, normalised to 0..1: the dithering threshold per pixel.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (v) => (v + 0.5) / 16,
);

const WIDTH = 320; // logical pixels across; height follows the window
const FPS = 20;
/** Seconds for the globe to turn once. */
const TURN_SECONDS = 90;
/** The giant word's face (fonts.css): pixel Anton on a 32px grid. */
const WORD_FONT = "32px SovDisplayL";

/** The debate's line icons, "#" = lit. */
const ICONS: string[][] = [
  // Scales.
  [
    ".....#.....",
    ".#########.",
    ".#...#...#.",
    "#.#..#..#.#",
    "#.#..#..#.#",
    "###..#..###",
    ".....#.....",
    ".....#.....",
    "...#####...",
  ],
  // Gavel.
  [
    ".##.......",
    "####......",
    ".####.....",
    "..####....",
    "...##.#...",
    ".....#.#..",
    "......#.#.",
    ".......#.#",
    "........#.",
    "#####.....",
  ],
  // Microphone.
  [
    "...###...",
    "..#...#..",
    "..#...#..",
    "..#...#..",
    "#.#...#.#",
    "#..###..#",
    ".#.....#.",
    "..#####..",
    "....#....",
    "..#####..",
  ],
  // Flag.
  [
    "#........",
    "#######..",
    "#.....#..",
    "#....#...",
    "#.....#..",
    "#######..",
    "#........",
    "#........",
    "#........",
  ],
  // Speech bubble.
  [
    "..#######..",
    ".#.......#.",
    "#..#.#.#..#",
    ".#.......#.",
    "..#####.#..",
    "......##...",
    "......#....",
  ],
];
/** Where each icon sits, as a share of the width and height. */
const ICON_AT: [number, number][] = [
  [0.035, 0.3],
  [0.94, 0.5],
  [0.05, 0.84],
  [0.6, 0.2],
  [0.95, 0.86],
];

/** A seeded PRNG, so the scene is the same on every visit. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class SovBackdrop {
  private ctx: CanvasRenderingContext2D;
  private w = WIDTH;
  private h = 180;
  private image!: ImageData;
  private sky!: Uint8ClampedArray; // the static night, copied in each frame
  /** The giant word's outline: pixel x, y. */
  private outline: { x: number; y: number }[] = [];
  private word = "";
  /** Dot grids: x, y and a phase for the shimmer. */
  private dots: { x: number; y: number; p: number }[] = [];
  private raf = 0;
  private last = 0;
  private start = performance.now();
  private running = false;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("2D canvas unavailable");
    this.ctx = ctx;
    this.resize();
    window.addEventListener("resize", this.onResize);
    document.addEventListener("visibilitychange", this.sync);
    new MutationObserver(this.sync).observe(document.body, {
      attributes: true,
      attributeFilter: ["class"],
    });
    new MutationObserver(this.onLang).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "lang"],
    });
    // The word needs its face: draw it again once the font has loaded.
    document.fonts?.load(WORD_FONT).then(
      () => this.onLang(true),
      () => {},
    );
    this.sync();
  }

  private get reduceMotion(): boolean {
    return prefersReducedMotion();
  }

  private sync = () => {
    const visible =
      !document.hidden && !document.body.classList.contains("in-game");
    if (visible && !this.reduceMotion) {
      if (!this.running) {
        this.running = true;
        this.raf = requestAnimationFrame(this.tick);
      }
    } else {
      this.running = false;
      cancelAnimationFrame(this.raf);
      if (visible) this.draw(performance.now());
    }
  };

  /** The language changed (or the font arrived): the giant word follows. */
  private onLang = (force: unknown = false) => {
    if (force === true || this.wordFor() !== this.word) {
      this.buildWord();
      if (!this.running) this.draw(performance.now());
    }
    this.sync();
  };

  private resizeTimer = 0;
  private onResize = () => {
    clearTimeout(this.resizeTimer);
    this.resizeTimer = window.setTimeout(() => {
      this.resize();
      if (!this.running) this.draw(performance.now());
    }, 120);
  };

  private resize() {
    const aspect = window.innerHeight / Math.max(1, window.innerWidth);
    this.w = WIDTH;
    this.h = Math.max(120, Math.min(560, Math.round(WIDTH * aspect)));
    this.canvas.width = this.w;
    this.canvas.height = this.h;
    this.image = this.ctx.createImageData(this.w, this.h);
    this.buildSky();
    this.buildWord();
    this.buildDots();
  }

  /** The night: ink, a bordeaux glow bottom left, a violet one top right. */
  private buildSky() {
    const { w, h } = this;
    this.sky = new Uint8ClampedArray(w * h * 4);
    const diag = Math.hypot(w, h);
    const glow = (d: number, reach: number) => {
      const t = Math.max(0, 1 - d / (diag * reach));
      return t * t;
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const b = BAYER[(y & 3) * 4 + (x & 3)];
        const wine = glow(Math.hypot(x, h - y), 0.55) * 1.5;
        const violet = glow(Math.hypot(w - x, y), 0.5) * 1.4;
        let c: RGB = (y / h) * 0.12 > b ? INK_HI : INK;
        if (violet > b) c = violet > b + 0.6 ? VIOLET_HI : VIOLET;
        if (wine > b) c = wine > b + 0.6 ? WINE_HI : WINE;
        this.sky[i * 4] = c[0];
        this.sky[i * 4 + 1] = c[1];
        this.sky[i * 4 + 2] = c[2];
        this.sky[i * 4 + 3] = 255;
      }
    }
  }

  private wordFor(): string {
    const lang = (document.documentElement.lang || "en").toLowerCase();
    return lang.startsWith("fr") ? "CONQUÉRIR" : "CONQUER";
  }

  /**
   * The giant word, in the club's condensed capitals scaled by whole
   * pixels, kept only as its outline. Empty until the font has loaded.
   */
  private buildWord() {
    const { w, h } = this;
    this.word = this.wordFor();
    this.outline = [];
    if (document.fonts && !document.fonts.check(WORD_FONT)) return;
    const off = document.createElement("canvas");
    const octx = off.getContext("2d", { willReadFrequently: true });
    if (!octx) return;
    octx.font = WORD_FONT;
    const tw = Math.ceil(octx.measureText(this.word).width) + 4;
    const th = 52;
    off.width = tw;
    off.height = th;
    octx.font = WORD_FONT;
    octx.fillStyle = "#fff";
    octx.textBaseline = "alphabetic";
    octx.fillText(this.word, 2, 40);
    const src = octx.getImageData(0, 0, tw, th).data;
    // The glyphs' own box, so the word centres on its ink.
    let top = th;
    let bottom = -1;
    let left = tw;
    let right = -1;
    for (let y = 0; y < th; y++) {
      for (let x = 0; x < tw; x++) {
        if (src[(y * tw + x) * 4 + 3] < 128) continue;
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    }
    if (bottom < 0) return;
    const gw = right - left + 1;
    const gh = bottom - top + 1;
    const k = Math.max(1, Math.min(2, Math.floor((w * 0.94) / gw)));
    const x0 = Math.round((w - gw * k) / 2);
    const mid = Math.round(h * 0.6);
    const y0 = Math.max(2, Math.min(h - gh * k - 6, mid - (gh * k) / 2));
    const lit = (x: number, y: number) => {
      const sx = Math.floor((x - x0) / k) + left;
      const sy = Math.floor((y - y0) / k) + top;
      if (sx < left || sx > right || sy < top || sy > bottom) return false;
      return src[(sy * tw + sx) * 4 + 3] >= 128;
    };
    for (let y = y0; y < y0 + gh * k; y++) {
      for (let x = x0; x < x0 + gw * k; x++) {
        if (!lit(x, y)) continue;
        if (
          !lit(x - 1, y) ||
          !lit(x + 1, y) ||
          !lit(x, y - 1) ||
          !lit(x, y + 1)
        ) {
          this.outline.push({ x, y });
        }
      }
    }
  }

  /** Two grids of dots, on the left and low on the right. */
  private buildDots() {
    const { w, h } = this;
    const rand = rng(1945);
    this.dots = [];
    const patch = (x0: number, y0: number, cols: number, rows: number) => {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          // The patch frays at its edges.
          const edge = Math.min(c, r, cols - 1 - c, rows - 1 - r);
          if (edge < 2 && rand() > 0.35 + edge * 0.3) continue;
          this.dots.push({ x: x0 + c * 4, y: y0 + r * 4, p: rand() });
        }
      }
    };
    patch(8, Math.round(h * 0.46), 12, Math.max(5, Math.round(h * 0.05)));
    patch(w - 66, Math.round(h * 0.7), 14, Math.max(5, Math.round(h * 0.05)));
  }

  private tick = (now: number) => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.tick);
    if (now - this.last < 1000 / FPS) return;
    this.last = now;
    this.draw(now);
  };

  private put(x: number, y: number, c: RGB) {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= this.w || yi >= this.h) return;
    const i = (yi * this.w + xi) * 4;
    const px = this.image.data;
    px[i] = c[0];
    px[i + 1] = c[1];
    px[i + 2] = c[2];
  }

  /** The wireframe globe, top right, tilted, its meridians turning. */
  private drawGlobe(time: number) {
    const r = Math.round(Math.min(this.h * 0.36, this.w * 0.2));
    const cx = this.w - r * 0.72;
    const cy = r * 0.8;
    const tilt = 0.38;
    const ct = Math.cos(tilt);
    const st = Math.sin(tilt);
    const turn = ((time / TURN_SECONDS) % 1) * Math.PI * 2;
    const plot = (lat: number, lon: number) => {
      const x = Math.cos(lat) * Math.sin(lon);
      const y = Math.sin(lat);
      const z = Math.cos(lat) * Math.cos(lon);
      const y2 = y * ct - z * st;
      const z2 = y * st + z * ct;
      this.put(cx + x * r, cy - y2 * r, z2 > 0 ? LINE : LINE_BACK);
    };
    const steps = Math.round(r * 7);
    // Parallels every 30°.
    for (let k = -2; k <= 2; k++) {
      const lat = (k * Math.PI) / 6;
      for (let s = 0; s < steps; s++) plot(lat, (s / steps) * Math.PI * 2);
    }
    // Meridians every 30°, turning.
    for (let k = 0; k < 6; k++) {
      const lon = turn + (k * Math.PI) / 6;
      for (let s = 0; s < steps; s++) {
        plot((s / steps) * Math.PI * 2 - Math.PI, lon);
      }
    }
    // The rim.
    for (let s = 0; s < steps; s++) {
      const a = (s / steps) * Math.PI * 2;
      this.put(cx + Math.cos(a) * r, cy + Math.sin(a) * r, LINE);
    }
  }

  /** The debate's icons, each bobbing by a pixel in its own time. */
  private drawIcons(time: number) {
    ICONS.forEach((rows, n) => {
      const [fx, fy] = ICON_AT[n];
      const x0 = Math.round(fx * this.w - rows[0].length / 2);
      const bob = Math.floor(time * 0.8 + n * 0.37) % 2;
      const y0 = Math.round(fy * this.h - rows.length / 2) - bob;
      rows.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) {
          if (row[x] === "#") this.put(x0 + x, y0 + y, ICON);
        }
      });
    });
  }

  private draw(now: number) {
    const time = (now - this.start) / 1000;
    this.image.data.set(this.sky);

    // Dot grids, a slow shimmer crossing them.
    for (const d of this.dots) {
      const wave = Math.sin(time * 0.9 - d.x * 0.05 - d.y * 0.03 + d.p);
      this.put(d.x, d.y, wave > 0.82 ? DOT_HI : DOT);
    }

    this.drawGlobe(time);
    this.drawIcons(time);

    // The giant word, a slanted light crossing it now and then.
    const sweep = ((time / 11) % 1) * 1.6 - 0.3;
    const span = this.w + this.h * 0.5;
    for (const p of this.outline) {
      const d = Math.abs((p.x + p.y * 0.5) / span - sweep);
      // A watermark: at the lines' own brightness it cut through the
      // title and the slogan in front of it.
      this.put(p.x, p.y, d < 0.02 ? LINE : WORD);
    }

    this.ctx.putImageData(this.image, 0, 0);
  }
}

/** Starts the backdrop on #sov-backdrop, if the page has one. */
export function startSovBackdrop(): void {
  const canvas = document.getElementById("sov-backdrop");
  if (!(canvas instanceof HTMLCanvasElement)) return;
  try {
    new SovBackdrop(canvas);
  } catch (e) {
    console.warn("Background animation unavailable", e);
  }
}
