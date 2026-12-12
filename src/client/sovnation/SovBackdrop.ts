import { prefersReducedMotion } from "../utilities/ReducedMotion";
/**
 * SovNation's animated homepage background, drawn in pixels on a small canvas
 * that CSS scales up without smoothing.
 *
 * Layers, back to front: a dithered night sky, an Art deco sunburst turning
 * slowly from the horizon, drifting motes, and a stepped Art deco skyline
 * whose windows light up and go out. Colours are MUN'int's: ink, a deep
 * bordeaux horizon, champagne gold and white, kept dark so the page reads
 * on top of it.
 *
 * It pauses while a game runs (body.in-game) or the tab is hidden, and draws
 * a single still frame when Reduce motion is on.
 */

type RGB = readonly [number, number, number];

// A dusk sky, brighter towards the horizon; the skyline stays near black.
const SKYLINE: RGB = [11, 6, 20];
const NIGHT: RGB = [30, 16, 48];
const INK: RGB = [50, 27, 66];
const WINE: RGB = [88, 26, 58];
const BORDEAUX_LO: RGB = [110, 10, 38];
const BORDEAUX: RGB = [125, 15, 47];
const RAY_NEAR: RGB = [138, 104, 72];
const RAY_FAR: RGB = [82, 52, 64];
const GOLD: RGB = [215, 180, 106];
const CHAMPAGNE: RGB = [241, 220, 166];
const WHITE: RGB = [255, 255, 255];

// 4×4 Bayer matrix, normalised to 0..1: the dithering threshold per pixel.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (v) => (v + 0.5) / 16,
);

const WIDTH = 320; // logical pixels across; height follows the window
const FPS = 24;
const RAYS = 18;

interface Mote {
  x: number;
  y: number;
  speed: number;
  phase: number;
  mauve: boolean;
}

interface Tower {
  x: number;
  w: number;
  h: number;
  steps: number;
  spire: number;
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

/** A seeded PRNG, so the skyline is the same on every visit. */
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
  private sky!: Uint8ClampedArray; // the static sky, copied in each frame
  private angle!: Float32Array; // per-pixel angle from the sun
  private dist!: Float32Array; // per-pixel distance from the sun, 0..1
  private skyline!: Uint8Array; // 1 where a building stands
  private windows: { x: number; y: number; phase: number; speed: number }[] =
    [];
  private motes: Mote[] = [];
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
    this.h = Math.max(120, Math.min(400, Math.round(WIDTH * aspect)));
    this.canvas.width = this.w;
    this.canvas.height = this.h;
    this.image = this.ctx.createImageData(this.w, this.h);
    this.buildSky();
    this.buildSkyline();
    this.buildMotes();
  }

  private buildSky() {
    const { w, h } = this;
    this.sky = new Uint8ClampedArray(w * h * 4);
    this.angle = new Float32Array(w * h);
    this.dist = new Float32Array(w * h);
    const sunX = w / 2;
    const sunY = h * 0.78;
    const maxD = Math.hypot(w / 2, sunY);
    for (let y = 0; y < h; y++) {
      // Night at the top, ink in the middle, mauve near the horizon.
      const t = y / h;
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const b = BAYER[(y & 3) * 4 + (x & 3)];
        let c: RGB;
        if (t < 0.5) {
          c = t * 2 > b ? INK : NIGHT;
        } else {
          c = (t - 0.5) * 2 > b + 0.15 ? WINE : INK;
        }
        this.sky[i * 4] = c[0];
        this.sky[i * 4 + 1] = c[1];
        this.sky[i * 4 + 2] = c[2];
        this.sky[i * 4 + 3] = 255;
        this.angle[i] = Math.atan2(y - sunY, x - sunX);
        this.dist[i] = Math.hypot(x - sunX, y - sunY) / maxD;
      }
    }
  }

  private buildSkyline() {
    const { w, h } = this;
    const rand = rng(1919);
    this.skyline = new Uint8Array(w * h);
    this.windows = [];
    const towers: Tower[] = [];
    let x = -4;
    while (x < w) {
      const tw = 10 + Math.floor(rand() * 18);
      const centre = 1 - Math.abs((x + tw / 2) / w - 0.5) * 2; // taller mid-screen
      const th = Math.floor(h * (0.08 + rand() * 0.12 + centre * 0.12));
      towers.push({
        x,
        w: tw,
        h: th,
        steps: 1 + Math.floor(rand() * 3),
        spire: rand() < 0.35 ? 3 + Math.floor(rand() * 8) : 0,
      });
      x += tw + Math.floor(rand() * 3);
    }
    for (const t of towers) {
      // Stepped Art deco setbacks: each step is narrower and taller.
      for (let s = 0; s <= t.steps; s++) {
        const inset = s * 2;
        const top = h - t.h - s * 4;
        for (let yy = Math.max(0, top); yy < h; yy++) {
          for (let xx = t.x + inset; xx < t.x + t.w - inset; xx++) {
            if (xx >= 0 && xx < w) this.skyline[yy * w + xx] = 1;
          }
        }
      }
      const peak = h - t.h - t.steps * 4;
      const mid = Math.floor(t.x + t.w / 2);
      for (let s = 1; s <= t.spire; s++) {
        if (mid >= 0 && mid < w && peak - s >= 0)
          this.skyline[(peak - s) * w + mid] = 1;
      }
      // Windows on a 3×4 grid.
      for (let yy = h - t.h + 3; yy < h - 2; yy += 4) {
        for (let xx = t.x + 2; xx < t.x + t.w - 2; xx += 3) {
          if (xx >= 0 && xx < w && rand() < 0.45) {
            this.windows.push({
              x: xx,
              y: yy,
              phase: rand() * Math.PI * 2,
              speed: 0.15 + rand() * 0.5,
            });
          }
        }
      }
    }
  }

  private buildMotes() {
    const rand = rng(14);
    this.motes = Array.from({ length: 70 }, () => ({
      x: rand() * this.w,
      y: rand() * this.h,
      speed: 1.5 + rand() * 4,
      phase: rand() * Math.PI * 2,
      mauve: rand() < 0.5,
    }));
  }

  private tick = (now: number) => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.tick);
    if (now - this.last < 1000 / FPS) return;
    this.last = now;
    this.draw(now);
  };

  private draw(now: number) {
    const { w, h } = this;
    const time = (now - this.start) / 1000;
    const px = this.image.data;
    px.set(this.sky);

    // Sunburst: alternating rays, dithered, fading with distance.
    const turn = time * 0.025;
    const rayWidth = (Math.PI * 2) / RAYS;
    const breathe = 0.85 + 0.15 * Math.sin(time * 0.6);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const d = this.dist[i];
        if (d > 0.95) continue;
        let a = (this.angle[i] + turn) / rayWidth;
        a -= Math.floor(a);
        const lit = a < 0.5;
        if (!lit) continue;
        // Kept low: the backdrop must stay gentle on the eyes behind the menu.
        const strength = (1 - d / 0.95) * breathe * 0.4;
        const b = BAYER[(y & 3) * 4 + (x & 3)];
        if (strength > b) {
          const c = d < 0.25 ? RAY_NEAR : RAY_FAR;
          px[i * 4] = c[0];
          px[i * 4 + 1] = c[1];
          px[i * 4 + 2] = c[2];
        }
      }
    }

    // The sun's disc, with a cream rim that pulses.
    const sunX = w / 2;
    const sunY = h * 0.78;
    const r = Math.max(10, h * 0.11);
    for (let y = Math.floor(sunY - r - 2); y <= sunY + r + 2; y++) {
      for (let x = Math.floor(sunX - r - 2); x <= sunX + r + 2; x++) {
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const dd = Math.hypot(x - sunX, y - sunY);
        const i = (y * w + x) * 4;
        let c: RGB | null = null;
        if (dd <= r) {
          // Horizontal bands, like a deco sun.
          const band = Math.floor((y - (sunY - r)) / 3) % 2 === 0;
          c = band ? GOLD : mix(GOLD, BORDEAUX, 0.55);
        } else if (dd <= r + 1.2) {
          c =
            Math.sin(time * 1.3) * 0.5 + 0.5 >
            BAYER[(y & 3) * 4 + (x & 3)] * 0.8
              ? WHITE
              : CHAMPAGNE;
        }
        if (c) {
          px[i] = c[0];
          px[i + 1] = c[1];
          px[i + 2] = c[2];
        }
      }
    }

    // Motes rising and twinkling.
    for (const m of this.motes) {
      const y = (((m.y - time * m.speed) % h) + h) % h;
      const x = (m.x + Math.sin(time * 0.4 + m.phase) * 4 + w) % w;
      const tw = Math.sin(time * 2 + m.phase);
      if (tw < -0.2) continue;
      const i = (Math.floor(y) * w + Math.floor(x)) * 4;
      const c = tw > 0.7 ? WHITE : m.mauve ? CHAMPAGNE : BORDEAUX;
      px[i] = c[0];
      px[i + 1] = c[1];
      px[i + 2] = c[2];
    }

    // Skyline in front, then its windows.
    for (let i = 0; i < w * h; i++) {
      if (this.skyline[i]) {
        px[i * 4] = SKYLINE[0];
        px[i * 4 + 1] = SKYLINE[1];
        px[i * 4 + 2] = SKYLINE[2];
      }
    }
    for (const win of this.windows) {
      const on = Math.sin(time * win.speed + win.phase);
      if (on < 0.35) continue;
      const i = (win.y * w + win.x) * 4;
      const c = on > 0.9 ? WHITE : on > 0.6 ? CHAMPAGNE : BORDEAUX_LO;
      px[i] = c[0];
      px[i + 1] = c[1];
      px[i + 2] = c[2];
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
