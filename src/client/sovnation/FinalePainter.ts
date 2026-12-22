/**
 * The last scene of a game, in big pixels over the map: what is painted at
 * each instant (Finale.ts shows it). A victory hoists the flag under rolls of
 * gold light, then throws confetti; a defeat lets the dark close in until the
 * last light goes out, the flag at half mast.
 */

import { DEFEAT, VICTORY } from "./FinaleTimes";

export type Rgb = readonly [number, number, number];

/** A flag's picture, or none: then two bands of the country's own tones. */
export interface FlagPixels {
  w: number;
  h: number;
  /** RGBA, row after row. */
  data: Uint8ClampedArray;
}

export const FLAG_W = 48;
export const FLAG_H = 32;
/** Rows of the scene from the top of the picture to the foot of the pole. */
export const CREST = 104;

interface Scrap {
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  born: number;
  color: Rgb;
}

const GOLD: Rgb = [250, 196, 70];
const BRONZE: Rgb = [176, 112, 34];
const PALE: Rgb = [255, 240, 196];
const EDGE: Rgb = [24, 17, 14];
/** Seconds a rocket takes to climb. */
const CLIMB = 0.6;
/** Leaves on each branch of the laurels, from the foot up. */
const LEAVES = 15;
/** The grid of dots pixel art shades with, 0..1. */
const SIEVE = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (n) => (n + 0.5) / 16,
);

/** Rolls of light leave the flag on each beat, and with the confetti. */
const WAVES = [...VICTORY.beats, VICTORY.climax];

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const soft = (v: number) => {
  const t = clamp(v);
  return t * t * (3 - 2 * t);
};

function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class FinalePainter {
  private readonly buffer: ImageData;
  private readonly scraps: Scrap[];
  private readonly streamers: Scrap[];

  constructor(
    private readonly ctx: CanvasRenderingContext2D,
    private readonly w: number,
    private readonly h: number,
    private readonly kind: "victory" | "defeat",
    private readonly tones: readonly [Rgb, Rgb],
    private readonly flag: FlagPixels | null,
  ) {
    this.buffer = ctx.createImageData(w, h);
    this.scraps = kind === "victory" ? this.confetti() : this.ashes();
    this.streamers = kind === "victory" ? this.ribbons() : [];
  }

  /** Where the pole stands: the flag flies to its right. */
  private get pole() {
    return { x: Math.round(this.w / 2 - FLAG_W / 2), top: 40, foot: CREST };
  }

  paint(t: number): void {
    this.buffer.data.fill(0);
    if (this.kind === "victory") this.victory(t);
    else this.defeat(t);
    this.ctx.putImageData(this.buffer, 0, 0);
  }

  private put(x: number, y: number, c: Rgb, alpha = 1): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const d = this.buffer.data;
    const i = (y * this.w + x) * 4;
    d[i] = c[0];
    d[i + 1] = c[1];
    d[i + 2] = c[2];
    d[i + 3] = Math.max(d[i + 3], Math.round(alpha * 255));
  }

  // ------------------------------------------------------------- a victory

  private victory(t: number): void {
    const cx = this.w / 2;
    const cy = this.pole.top + FLAG_H / 2;
    const reach = Math.hypot(cx, this.h);
    const rays = soft((t - VICTORY.beats[2]) / 1.1);
    const flare =
      t < VICTORY.climax ? 0 : clamp(1 - (t - VICTORY.climax) / 1.4);
    const spread = this.h * (0.62 + 0.45 * flare);
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const far = Math.sqrt(dx * dx + dy * dy);
        const dot = SIEVE[(y & 3) * 4 + (x & 3)];
        let light = 0;
        for (const beat of WAVES) {
          const age = t - beat;
          if (age < 0 || age > 1.3) continue;
          const at = reach * soft(age / 1.3);
          const off = Math.abs(far - at);
          light = Math.max(light, (1 - off / 18) * (1.1 - age / 1.3));
        }
        if (rays > 0 && far > 6 && far < spread) {
          // Sixteen beams of a low sun, turning slowly behind the flag.
          const turn = (Math.atan2(dy, dx) / Math.PI) * 8 + t * 0.22;
          const inside = Math.abs((turn - Math.floor(turn)) * 2 - 1);
          if (inside > 0.5) {
            light = Math.max(light, rays * (1 - far / spread) * 0.95);
          }
        }
        if (light > dot) {
          this.put(x, y, light - dot > 0.55 ? PALE : GOLD, 0.62);
        }
      }
    }
    for (const [i, r] of VICTORY.rockets.entries()) this.rocket(i, r, t);
    this.laurels(t);
    this.mast(soft(t / VICTORY.title), t, 1.6, 0);
    for (const s of this.streamers) this.stream(s, t);
    for (const s of this.scraps) this.fall(s, t);
  }

  /** One rocket: its trail, then two crowns of stars that fall and go out. */
  private rocket(
    n: number,
    { bursts, x: across, y: down }: (typeof VICTORY.rockets)[number],
    t: number,
  ): void {
    const age = t - bursts;
    if (age < -CLIMB || age > 2.4) return;
    const x = this.w * across;
    const y = this.h * down;
    if (age < 0) {
      for (let j = 0; j < 14; j++) {
        const at = (age + CLIMB) / CLIMB - j * 0.022;
        if (at < 0) break;
        const up = 1 - (1 - at) ** 2;
        const wobble = Math.round(Math.sin(at * 22) * 0.7);
        this.put(
          Math.round(x) + wobble,
          Math.round(y + (this.h * 0.92 - y) * (1 - up)),
          j < 3 ? PALE : GOLD,
          1 - j / 16,
        );
      }
      return;
    }
    const color = [this.tones[0], GOLD, this.tones[1]][n % 3];
    if (age < 0.09) this.disc(x, y, 7, PALE);
    const stars = 30;
    for (let i = 0; i < stars; i++) {
      const inner = i % 3 === 0;
      const a = (i / stars) * Math.PI * 2 + n;
      const v = (inner ? 26 : 52) * (0.92 + ((i * 37) % 11) / 70);
      const life = 1.3 + ((i * 53) % 10) / 10;
      for (let j = 0; j < 6; j++) {
        const at = age - j * 0.035;
        if (at < 0 || age > life) break;
        const out = (1 - Math.exp(-2.4 * at)) / 2.4;
        // Stars twinkle before they go out.
        if (age > life * 0.6 && ((i + Math.floor(t * 12)) & 1) === 0) break;
        const X = Math.round(x + Math.cos(a) * v * out * 1.15);
        const Y = Math.round(y + Math.sin(a) * v * out + 9 * at * at);
        const c = j === 0 ? PALE : inner ? GOLD : color;
        this.put(X, Y, c, 1 - j / 7);
        if (j < 2 && !inner && age < life * 0.6) this.put(X + 1, Y, c);
      }
    }
  }

  private disc(cx: number, cy: number, r: number, c: Rgb): void {
    for (let y = -r; y <= r; y++) {
      for (let x = -r; x <= r; x++) {
        if (x * x + y * y <= r * r) {
          this.put(Math.round(cx) + x, Math.round(cy) + y, c);
        }
      }
    }
  }

  /** Two gold branches round the flag, leaf after leaf from the foot. */
  private laurels(t: number): void {
    const cx = this.w / 2;
    const cy = this.pole.top + FLAG_H / 2 + 3;
    const grown = ((t - VICTORY.beats[2]) / 1.5) * LEAVES;
    if (grown <= 0) return;
    for (const side of [-1, 1]) {
      const place = (i: number) => {
        const a = Math.PI * (0.45 - (i / LEAVES) * 0.69);
        const r = 43 - 3 * (i / LEAVES);
        return { a, x: cx + side * Math.cos(a) * r, y: cy + Math.sin(a) * r };
      };
      for (let i = 0; i < Math.min(LEAVES, grown); i += 0.12) {
        const { x, y } = place(i);
        this.put(Math.round(x), Math.round(y), BRONZE);
        this.put(Math.round(x), Math.round(y) + 1, EDGE);
      }
      for (let i = 0; i < LEAVES; i++) {
        const size = soft((grown - i) / 2);
        if (size <= 0.15) continue;
        const { a, x, y } = place(i + 0.5);
        // Along the branch, opened a little to one side then the other.
        const along = Math.atan2(-Math.cos(a), side * Math.sin(a));
        // A glint runs up both branches with the bouquet of rockets.
        const glint = Math.abs((t - VICTORY.climax) * 14 - i) < 1.6;
        for (const open of [-0.75, 0.75]) {
          this.leaf(x, y, along + open, size, glint);
        }
      }
    }
  }

  private leaf(
    x: number,
    y: number,
    angle: number,
    size: number,
    glint: boolean,
  ): void {
    const long = 4.4 * size;
    const wide = 2 * size;
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const mx = x + ux * long;
    const my = y + uy * long;
    for (let Y = Math.floor(my - 6); Y <= my + 6; Y++) {
      for (let X = Math.floor(mx - 6); X <= mx + 6; X++) {
        const dx = X - mx;
        const dy = Y - my;
        const u = dx * ux + dy * uy;
        const v = dy * ux - dx * uy;
        const body = (u / long) ** 2 + (v / wide) ** 2;
        const rim = (u / (long + 1)) ** 2 + (v / (wide + 1)) ** 2;
        if (body < 1) {
          const lit = v * Math.sign(ux || 1) < 0;
          this.put(X, Y, glint ? PALE : lit ? GOLD : BRONZE);
        } else if (rim < 1 && !this.solid(X, Y)) this.put(X, Y, EDGE);
      }
    }
  }

  private solid(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return true;
    return this.buffer.data[(y * this.w + x) * 4 + 3] === 255;
  }

  /** Paper ribbons, thrown with the confetti, uncurling as they fall. */
  private ribbons(): Scrap[] {
    const rnd = random(23);
    const colors: Rgb[] = [GOLD, this.tones[0], PALE, this.tones[1]];
    return Array.from({ length: 22 }, (_, i) => ({
      x: i % 2 === 0 ? -2 : this.w + 2,
      y: this.h * 0.96,
      vx: (i % 2 === 0 ? 1 : -1) * this.w * (0.15 + rnd() * 0.75),
      vy: -this.h * (1.2 + rnd() * 0.75),
      spin: rnd() * 10,
      born: VICTORY.climax + rnd() * 0.2,
      color: colors[i % colors.length],
    }));
  }

  private stream(s: Scrap, t: number): void {
    for (let j = 0; j < 52; j++) {
      const age = t - s.born - j * 0.011;
      if (age < 0) return;
      const { x, y } = this.drift(s, age);
      const curl = Math.sin(j * 0.38 + age * 5 + s.spin);
      const shade = curl > 0 ? 1 : 0.68;
      const c = s.color.map((v) => v * shade) as unknown as Rgb;
      this.put(Math.round(x + curl * 2.2), Math.round(y), c);
      this.put(Math.round(x + curl * 2.2) + 1, Math.round(y), c);
    }
  }

  /** Paper thrown up: it soon loses its speed, then drifts down. */
  private drift(s: Scrap, age: number): { x: number; y: number } {
    const drag = 1.9;
    const gone = (1 - Math.exp(-drag * age)) / drag;
    return {
      x: s.x + s.vx * gone,
      y: s.y + s.vy * gone + 34 * Math.max(0, age - gone),
    };
  }

  private confetti(): Scrap[] {
    const rnd = random(7);
    const colors: Rgb[] = [this.tones[0], GOLD, this.tones[1], PALE];
    const out: Scrap[] = [];
    // Two cannons at the bottom corners, then a rain from above.
    for (let i = 0; i < 230; i++) {
      const left = i % 2 === 0;
      const up = this.h * (1.1 + rnd() * 0.9);
      out.push({
        x: left ? -2 : this.w + 2,
        y: this.h * 0.96,
        vx: (left ? 1 : -1) * this.w * (0.12 + rnd() * 0.5),
        vy: -up,
        spin: rnd() * 10,
        born: VICTORY.climax + rnd() * 0.25,
        color: colors[i % colors.length],
      });
    }
    for (let i = 0; i < 170; i++) {
      out.push({
        x: rnd() * this.w,
        y: -4,
        vx: (rnd() - 0.5) * 12,
        vy: 26 + rnd() * 22,
        spin: rnd() * 10,
        born: VICTORY.climax + 0.4 + rnd() * 3.4,
        color: colors[i % colors.length],
      });
    }
    return out;
  }

  private fall(s: Scrap, t: number): void {
    const age = t - s.born;
    if (age < 0) return;
    const at = s.vy < 0 ? this.drift(s, age) : { x: s.x, y: s.y + s.vy * age };
    const x = Math.round(at.x + Math.sin(age * 3 + s.spin) * 3);
    const y = Math.round(at.y);
    const face = Math.sin(age * 9 + s.spin);
    const shade = face > 0 ? 1 : 0.72;
    const c: Rgb = [s.color[0] * shade, s.color[1] * shade, s.color[2] * shade];
    this.put(x, y, c);
    if (Math.abs(face) > 0.35) this.put(x + 1, y, c);
    if (Math.abs(face) > 0.75) {
      this.put(x, y + 1, c);
      this.put(x + 1, y + 1, c);
    }
  }

  // -------------------------------------------------------------- a defeat

  private defeat(t: number): void {
    const cx = this.w / 2;
    const cy = this.h * 0.62;
    const wide = Math.hypot(cx, this.h * 0.62);
    // The light left shrinks at each beat, by steps, and goes out.
    const second = soft((t - DEFEAT.beats[1]) / 0.5);
    const last = soft((t - DEFEAT.out) / 0.35);
    const first = soft(t / 0.6);
    const hole =
      wide * (1.25 - 0.5 * first - 0.4 * second) * (1 - last) - 6 * last;
    const ink: Rgb = [8, 9, 14];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const far = Math.hypot(x - cx, (y - cy) * 1.15);
        const dot = SIEVE[(y & 3) * 4 + (x & 3)];
        const dark = clamp((far - hole) / 26);
        if (dark > dot) this.put(x, y, ink, 0.55 + 0.25 * second + 0.02 * last);
      }
    }
    // Where the light was, one glow holds a moment longer.
    const glow = 1 - soft((t - DEFEAT.out) / 1.4);
    if (t > DEFEAT.out && glow > 0) {
      const r = 3 + 9 * glow;
      for (let y = -12; y <= 12; y++) {
        for (let x = -12; x <= 12; x++) {
          const near = 1 - Math.hypot(x, y) / r;
          if (near <= SIEVE[(y & 3) * 4 + (x & 3)] * 0.9) continue;
          this.put(
            Math.round(cx + x),
            Math.round(cy + y),
            near > 0.7 ? PALE : [226, 120, 48],
            0.85,
          );
        }
      }
    }
    const down = soft((t - DEFEAT.beats[1]) / (DEFEAT.title - DEFEAT.beats[1]));
    this.mast(1 - 0.75 * down, t, 0.6, 0.35 + 0.4 * down);
    for (const s of this.scraps) {
      const age = (t - s.born + 20) % 9;
      const x = Math.round(s.x + Math.sin(age * 0.9 + s.spin) * 6);
      const y = Math.round(s.y + s.vy * age);
      if (t > s.born) this.put(x, y, s.color, 0.8);
    }
  }

  private ashes(): Scrap[] {
    const rnd = random(11);
    const out: Scrap[] = [];
    for (let i = 0; i < 70; i++) {
      const ember = i % 6 === 0;
      out.push({
        x: rnd() * this.w,
        y: ember ? this.h * (0.7 + rnd() * 0.3) : -this.h * 0.1,
        vx: 0,
        vy: ember ? -(6 + rnd() * 8) : this.h * (0.09 + rnd() * 0.08),
        spin: rnd() * 10,
        born: rnd() * 2.5,
        color: ember ? [240, 128, 52] : [150, 150, 158],
      });
    }
    return out;
  }

  // --------------------------------------------------------------- the flag

  /**
   * The flag on its pole.
   * @param raised 0 at the foot, 1 at the top
   * @param wind   how much it flaps
   * @param grey   how much of its colour is gone
   */
  private mast(raised: number, t: number, wind: number, grey: number): void {
    const { x: px, top, foot } = this.pole;
    const wood: Rgb =
      this.kind === "victory" ? [196, 154, 74] : [104, 100, 104];
    const lit: Rgb =
      this.kind === "victory" ? [255, 226, 150] : [146, 142, 146];
    const edge: Rgb = [18, 16, 22];
    for (let y = top - 4; y <= foot; y++) {
      this.put(px - 3, y, edge);
      this.put(px - 2, y, lit);
      this.put(px - 1, y, wood);
      this.put(px, y, edge);
    }
    for (let y = -3; y <= 1; y++) {
      for (let x = -3; x <= 2; x++) {
        const rim = Math.hypot(x + 0.5, y + 1) > 2.6;
        if (Math.hypot(x + 0.5, y + 1) < 3.4) {
          this.put(px - 1 + x, top - 6 + y, rim ? edge : x < 0 ? lit : wood);
        }
      }
    }
    const from = foot - FLAG_H - 2;
    const at = Math.round(from + (top - 2 - from) * raised);
    for (let x = 0; x < FLAG_W; x++) {
      const free = x / FLAG_W;
      const phase = x * 0.24 - t * (2.2 + 2.2 * wind);
      const wave = Math.sin(phase) * free * 3 * wind + free * (1 - wind) * 5;
      const slope = Math.cos(phase) * free * wind;
      for (let y = -1; y <= FLAG_H; y++) {
        const X = px + 1 + x;
        const Y = at + y + Math.round(wave);
        if (y < 0 || y === FLAG_H || x === FLAG_W - 1) {
          this.put(X, Y, edge);
          continue;
        }
        const c = this.cloth(x, y);
        const light = 1 + 0.2 * Math.round(slope * 2) * 0.5;
        const l = 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2];
        const tint = (v: number) =>
          Math.max(0, Math.min(255, (v + (l * 0.75 - v) * grey) * light));
        this.put(X, Y, [tint(c[0]), tint(c[1]), tint(c[2])]);
      }
    }
  }

  private cloth(x: number, y: number): Rgb {
    const f = this.flag;
    if (f === null) return this.tones[y < FLAG_H / 2 ? 0 : 1];
    const X = Math.min(f.w - 1, Math.floor((x / (FLAG_W - 1)) * f.w));
    const Y = Math.min(f.h - 1, Math.floor((y / FLAG_H) * f.h));
    const i = (Y * f.w + X) * 4;
    if (f.data[i + 3] < 128) return this.tones[0];
    return [f.data[i], f.data[i + 1], f.data[i + 2]];
  }
}
