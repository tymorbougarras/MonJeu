import { prefersReducedMotion } from "../utilities/ReducedMotion";
import { LAND_BITS, LAND_H, LAND_W } from "./LandMask";
/**
 * SovNation's animated homepage background, drawn in pixels on a small canvas
 * that CSS scales up without smoothing.
 *
 * In the spirit of MUN'int's pages: a deep bordeaux night with white
 * elements. Back to front: a dithered bordeaux sky with a few white stars,
 * the whole Earth as a map of white dots (its real continents) under a slow
 * band of light, capitals that ping like delegations taking the floor, and
 * white dotted arcs drawn between them, each with a gold spark at its head:
 * the world's assembly talking.
 *
 * It pauses while a game runs (body.in-game) or the tab is hidden, and draws
 * a single still frame when Reduce motion is on.
 */

type RGB = readonly [number, number, number];

const NIGHT: RGB = [20, 9, 26];
const BORDEAUX_DEEP: RGB = [44, 6, 23];
const BORDEAUX: RGB = [68, 8, 32];
const DOT_DIM: RGB = [104, 56, 104];
const DOT: RGB = [150, 104, 150];
const GOLD: RGB = [215, 180, 106];
const CHAMPAGNE: RGB = [241, 220, 166];
const CREAM: RGB = [243, 236, 225];
const WHITE: RGB = [255, 255, 255];

// 4×4 Bayer matrix, normalised to 0..1: the dithering threshold per pixel.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (v) => (v + 0.5) / 16,
);

const WIDTH = 320; // logical pixels across; height follows the window
const FPS = 20;
/** Logical pixels between two dots of the map. */
const DOT_STEP = 3;
/** Seconds for the band of light to cross the map. */
const SWEEP_SECONDS = 16;
/** The map's centre longitude: Europe and Africa in the middle. */
const CENTRE_LON = 12;

/** Capitals that ping (lat, lon). */
const CAPITALS: readonly (readonly [number, number])[] = [
  [48.9, 2.4], // Paris
  [46.2, 6.1], // Geneva
  [36.8, 10.2], // Tunis
  [40.7, -74.0], // New York
  [38.9, -77.0], // Washington
  [19.4, -99.1], // Mexico City
  [-15.8, -47.9], // Brasília
  [-34.6, -58.4], // Buenos Aires
  [30.0, 31.2], // Cairo
  [9.0, 38.7], // Addis Ababa
  [-1.3, 36.8], // Nairobi
  [6.5, 3.4], // Lagos
  [-25.7, 28.2], // Pretoria
  [55.8, 37.6], // Moscow
  [28.6, 77.2], // New Delhi
  [39.9, 116.4], // Beijing
  [35.7, 139.7], // Tokyo
  [-6.2, 106.8], // Jakarta
  [-35.3, 149.1], // Canberra
  [45.4, -75.7], // Ottawa
  [24.7, 46.7], // Riyadh
  [41.0, 29.0], // Istanbul
];

interface Arc {
  from: number;
  to: number;
  start: number;
  duration: number;
}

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

/** The land mask, unpacked: 1 per land cell. */
function unpackLand(): Uint8Array {
  const bin = atob(LAND_BITS);
  const out = new Uint8Array(LAND_W * LAND_H);
  for (let i = 0; i < out.length; i++) {
    out[i] = (bin.charCodeAt(i >> 3) >> (i & 7)) & 1;
  }
  return out;
}

export class SovBackdrop {
  private ctx: CanvasRenderingContext2D;
  private w = WIDTH;
  private h = 180;
  private image!: ImageData;
  private sky!: Uint8ClampedArray; // the static sky, copied in each frame
  private land = unpackLand();
  /** The dots of the map: logical x, y and their share across it (0..1). */
  private dots: { x: number; y: number; u: number }[] = [];
  /** Where each capital sits on screen (snapped to a dot). */
  private pins: { x: number; y: number }[] = [];
  private stars: { x: number; y: number; phase: number; speed: number }[] = [];
  private arcs: Arc[] = [];
  private arcRand = rng(1945);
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
    new MutationObserver(this.sync).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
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
    this.buildMap();
    this.buildStars();
    this.arcs = [];
  }

  private buildSky() {
    const { w, h } = this;
    this.sky = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      const t = y / h;
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const b = BAYER[(y & 3) * 4 + (x & 3)];
        // Night at the top, deep bordeaux lower down, club bordeaux below.
        const c: RGB =
          t < 0.4
            ? t / 0.4 > b
              ? BORDEAUX_DEEP
              : NIGHT
            : (t - 0.4) / 0.6 > b + 0.15
              ? BORDEAUX
              : BORDEAUX_DEEP;
        this.sky[i * 4] = c[0];
        this.sky[i * 4 + 1] = c[1];
        this.sky[i * 4 + 2] = c[2];
        this.sky[i * 4 + 3] = 255;
      }
    }
  }

  /**
   * The map fills the width (2:1), or, on tall screens, half the height
   * with its sides cut; a little below the middle, clear of the top bar.
   */
  private mapFrame() {
    const mapH = Math.max(this.w / 2, this.h * 0.46);
    const mapW = mapH * 2;
    const x0 = this.w / 2 - mapW / 2;
    const y0 = Math.min(this.h - mapH, this.h * 0.54 - mapH / 2);
    return { x0, y0, mapW, mapH };
  }

  private buildMap() {
    const { x0, y0, mapW, mapH } = this.mapFrame();
    this.dots = [];
    for (let y = 1; y < this.h; y += DOT_STEP) {
      const v = (y - y0) / mapH;
      // No poles: the Arctic and Antarctic rows only clutter.
      if (v < 0.08 || v >= 0.86) continue;
      const row = Math.floor(v * LAND_H);
      for (let x = 1; x < this.w; x += DOT_STEP) {
        let u = (x - x0) / mapW + CENTRE_LON / 360;
        u -= Math.floor(u);
        const col = Math.floor(u * LAND_W);
        if (this.land[row * LAND_W + col] === 1) {
          this.dots.push({ x, y, u: (x - x0) / mapW });
        }
      }
    }
    this.pins = CAPITALS.map(([lat, lon]) => {
      let u = (lon - CENTRE_LON + 180) / 360;
      u -= Math.floor(u);
      const px = x0 + u * mapW;
      const py = y0 + ((90 - lat) / 180) * mapH;
      // Snapped to the nearest dot, so it sits on the map.
      let best = { x: Math.round(px), y: Math.round(py) };
      let bd = Infinity;
      for (const d of this.dots) {
        const dd = (d.x - px) ** 2 + (d.y - py) ** 2;
        if (dd < bd) {
          bd = dd;
          best = { x: d.x, y: d.y };
        }
      }
      return best;
    });
  }

  private buildStars() {
    const rand = rng(1919);
    const { y0 } = this.mapFrame();
    this.stars = Array.from({ length: 36 }, () => ({
      x: Math.floor(rand() * this.w),
      y: Math.floor(rand() * Math.max(8, y0 + 10)),
      phase: rand() * Math.PI * 2,
      speed: 0.5 + rand() * 1.5,
    }));
  }

  private tick = (now: number) => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.tick);
    if (now - this.last < 1000 / FPS) return;
    this.last = now;
    this.draw(now);
  };

  private put(x: number, y: number, c: RGB) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (xi < 0 || yi < 0 || xi >= this.w || yi >= this.h) return;
    const i = (yi * this.w + xi) * 4;
    const px = this.image.data;
    px[i] = c[0];
    px[i + 1] = c[1];
    px[i + 2] = c[2];
  }

  /** Keeps four arcs going, each between two capitals. */
  private updateArcs(time: number) {
    this.arcs = this.arcs.filter((a) => time < a.start + a.duration + 1.5);
    while (this.arcs.length < 4 && this.pins.length > 1) {
      const from = Math.floor(this.arcRand() * this.pins.length);
      let to = Math.floor(this.arcRand() * this.pins.length);
      if (to === from) to = (to + 1) % this.pins.length;
      this.arcs.push({
        from,
        to,
        start: time + this.arcRand() * 2,
        duration: 2.2 + this.arcRand() * 1.8,
      });
    }
  }

  private arcPoint(a: Arc, t: number): { x: number; y: number } {
    const p = this.pins[a.from];
    const q = this.pins[a.to];
    const lift = Math.min(40, Math.hypot(q.x - p.x, q.y - p.y) * 0.35);
    const cx = (p.x + q.x) / 2;
    const cy = (p.y + q.y) / 2 - lift;
    const s = 1 - t;
    return {
      x: s * s * p.x + 2 * s * t * cx + t * t * q.x,
      y: s * s * p.y + 2 * s * t * cy + t * t * q.y,
    };
  }

  private drawArc(a: Arc, time: number) {
    const k = (time - a.start) / a.duration;
    if (k < 0) return;
    const head = Math.min(1, k);
    // Once drawn, it thins out (every other dot), then goes.
    const fade = k > 1 ? (k - 1) * a.duration : 0;
    const p = this.pins[a.from];
    const q = this.pins[a.to];
    const steps = Math.max(12, Math.round(Math.hypot(q.x - p.x, q.y - p.y)));
    for (let s = 0; s <= steps * head; s++) {
      if (s % 2 === 1) continue;
      if (fade > 0.75 && s % 4 !== 0) continue;
      const pt = this.arcPoint(a, s / steps);
      this.put(pt.x, pt.y, fade > 0 ? CREAM : WHITE);
    }
    if (k <= 1) {
      const pt = this.arcPoint(a, head);
      this.put(pt.x, pt.y, GOLD);
      this.put(pt.x + 1, pt.y, CHAMPAGNE);
    }
  }

  private drawPing(i: number, time: number) {
    const pin = this.pins[i];
    // Each capital takes the floor in turn: a white ring that widens.
    const period = 7;
    const k = ((((time + i * 1.37) % period) + period) % period) / period;
    this.put(pin.x, pin.y, k < 0.5 ? WHITE : CREAM);
    if (k > 0.35) return;
    const r = 1 + (k / 0.35) * 5;
    const n = Math.max(8, Math.round(r * 6));
    for (let s = 0; s < n; s++) {
      if (k > 0.2 && s % 2 === 1) continue;
      const a = (s / n) * Math.PI * 2;
      this.put(pin.x + Math.cos(a) * r, pin.y + Math.sin(a) * r * 0.85, WHITE);
    }
  }

  private draw(now: number) {
    const time = (now - this.start) / 1000;
    this.image.data.set(this.sky);

    for (const s of this.stars) {
      const tw = Math.sin(time * s.speed + s.phase);
      if (tw < 0.2) continue;
      this.put(s.x, s.y, tw > 0.85 ? WHITE : tw > 0.5 ? CREAM : DOT_DIM);
    }

    // The map, with a band of light sweeping west to east.
    const band = ((time / SWEEP_SECONDS) % 1.4) - 0.2;
    for (const d of this.dots) {
      const near = Math.abs(d.u - band);
      const c =
        near < 0.025
          ? WHITE
          : near < 0.07
            ? CREAM
            : near < 0.14
              ? DOT
              : DOT_DIM;
      this.put(d.x, d.y, c);
    }

    this.updateArcs(time);
    for (const a of this.arcs) this.drawArc(a, time);
    for (let i = 0; i < this.pins.length; i++) this.drawPing(i, time);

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
