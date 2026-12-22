import type { FlagPixels } from "../../sovnation/FinalePainter";
import type { BombMoment } from "../Chronicle";
import { LAND_COLS, LAND_ROWS, type LandStep } from "../LandLog";
import { blast } from "./FilmBombs";
import { glow, scorch, sparks } from "./FilmFire";
import { FilmHistory, HEIGHTS, SAMPLE_S, type Sample } from "./FilmHistory";
import {
  FilmLand,
  GLOW,
  type Ground,
  MINE_PX,
  mixed,
  type Rgb,
  rgb,
  type Tones,
} from "./FilmLand";
import { type Face, fitted, type Letters, type Mask } from "./FilmLetters";
import {
  CHAMPAGNE,
  clamp,
  DIM,
  FilmPen,
  INK,
  type Look,
  PALE,
  soft,
} from "./FilmPen";
import type { FilmScript } from "./FilmScript";
import { BLAST, CAMERA, CAPTION, FILM, PICTURE, TITLE } from "./FilmTimes";

/**
 * Paints any instant of the film of a game: its world, its fires, its names
 * and its words, in whole pixels of the game's own colours. The same second
 * always gives the same picture, on the screen as in the saved video.
 */

/** A country of the film. */
export interface Actor extends Tones {
  name: string;
  flag: FlagPixels | null;
}

/** All it says, already in the reader's language. */
export interface FilmWords {
  /** Over the first picture. */
  title: string;
  under: string;
  /** For each star of the script: its two lines, and those of a battle on
   *  the map. */
  stars: { title: string; line: string; map: [string, string] | null }[];
  /** Under the last picture: one line after the other. */
  end: { title: string; lines: string[] };
  /** "38:12" for a tick. */
  clock: (tick: number) => string;
  /** "12e" and "3 %". */
  rank: (rank: number) => string;
  share: (part: number) => string;
  game: string;
  site: string;
}

export interface FilmPlay {
  script: FilmScript;
  words: FilmWords;
  actors: ReadonlyMap<number, Actor>;
  /** The player and who won, 0 for none. */
  me: number;
  winner: number;
  /** Cells of land in the world. */
  land: number;
  steps: readonly LandStep[];
  ground: Ground;
  groundNear: Ground;
}

const { w: W, map: MAP } = PICTURE;
/** Rows over the words that turn from map to ink. */
const DUSK = 14;
/** The bar of who has what. */
const BAR = { x: 16, y: 497, w: W - 32, h: 27 } as const;
/** The feet of the two lines of words. */
const LINES = [454, 482] as const;
const ACCENT = /[À-ÅÈ-ÖÙ-ÝĀ-Ž]/;
/** The widest a player's name can be. */
const HERO = 210;
const FLAG = { w: 54, h: 36, y: 441 } as const;
const REST: Rgb = [72, 62, 74];

/** Fire and smoke, a name's letters, the dark line around them. */
export const OVER = { fire: 1, letter: 2, edge: 3 } as const;

/** What a photograph holds. */
export interface Taken {
  /** Its corner in the sheet. */
  x: number;
  y: number;
  /** For each of its pixels: what stands there over the map (OVER, 0 for
   *  nothing), and whose the land is. */
  over: Uint8Array;
  owner: Uint16Array;
  /** Where in it the place is. */
  mark: { x: number; y: number };
  /** The cell of the land log one of its pixels shows. */
  cellAt: (x: number, y: number) => { x: number; y: number };
}

interface View {
  /** The cell at the top left, and pixels a cell. */
  x: number;
  y: number;
  z: number;
}

interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

const touch = (a: Box, b: Box) =>
  a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

const within = (a: Box, b: Box) =>
  b.x0 >= a.x0 && b.x1 <= a.x1 && b.y0 >= a.y0 && b.y1 <= a.y1;

export class FilmPainter {
  private readonly pen: FilmPen;
  private readonly land: FilmLand;
  private readonly history: FilmHistory;
  private readonly across = new Int32Array(W);
  private last = -1;

  constructor(
    /** 960 x 540, RGBA. The map's part is clear once the last chord shows
     *  the map itself under it. */
    sheet: { data: Uint8ClampedArray },
    private readonly play: FilmPlay,
    private readonly letters: Letters,
  ) {
    this.pen = new FilmPen(sheet);
    this.land = new FilmLand(
      play.steps,
      play.ground,
      play.groundNear,
      play.actors,
      play.me,
    );
    this.history = new FilmHistory(play.steps, play.script.clock, play.me);
  }

  /** Reads the game ahead, a little at a time: false once it is ready. */
  prepare(): boolean {
    return this.history.next();
  }

  paint(second: number): void {
    const t = Math.max(0, Math.min(FILM.length, second));
    this.goTo(t);
    const view = this.viewAt(t);
    this.map(view);
    this.glows(view, t);
    this.fires(view, t);
    if (t >= FILM.opens) this.names(view, t);
    this.titles(view, t);
    this.lastChord(t);
    this.opening(t);
    this.band(t);
  }

  /**
   * That second seen from close, over a place, `w` x `h` of the sheet's
   * pixels: a photograph for the front page, without a word but the names of
   * the countries that hold in it. Says what is under each of its pixels.
   */
  photograph(
    second: number,
    at: { x: number; y: number },
    w: number,
    h: number,
    /** The part of its height that no word will cover, from the top. */
    clear: number,
  ): Taken {
    this.goTo(second);
    const view = this.closeTo(at, CAMERA.near);
    this.map(view);
    this.glows(view, second);
    const map = this.pen.px.slice(0, W * MAP);
    this.fires(view, second);
    const scene = this.pen.px.slice(0, W * MAP);
    const [px, py] = [(at.x - view.x) * view.z, (at.y - view.y) * view.z];
    const cut = (from: number, all: number, seen: number) =>
      Math.round(Math.max(0, Math.min(all - seen, from)));
    const x = cut(px - w / 2, W, w);
    const y = cut(py - (h * clear) / 2, MAP, h);
    const frame = { x0: x, x1: x + w, y0: y, y1: y + h * clear };
    this.names(view, second, [], frame);
    const over = new Uint8Array(w * h);
    const owner = new Uint16Array(w * h);
    const cell = (v: number, from: number) =>
      Math.floor(from + (v + 0.5) / view.z);
    for (let r = 0, i = 0; r < h; r++) {
      const row = cell(y + r, view.y) * LAND_COLS;
      for (let c = 0; c < w; c++, i++) {
        const p = (y + r) * W + x + c;
        const seen = this.pen.px[p];
        if (seen !== scene[p]) {
          over[i] = ((seen >> 8) & 255) > 120 ? OVER.letter : OVER.edge;
        } else if (seen !== map[p]) {
          over[i] = OVER.fire;
        }
        owner[i] = this.land.owner[row + cell(x + c, view.x)];
      }
    }
    return {
      x,
      y,
      over,
      owner,
      mark: { x: px - x, y: py - y },
      cellAt: (c, r) => ({
        x: view.x + (x + c + 0.5) / view.z,
        y: view.y + (y + r + 0.5) / view.z,
      }),
    };
  }

  // ------------------------------------------------------------- the world

  private goTo(t: number): void {
    const { land, play } = this;
    const { clock } = play.script;
    if (t < this.last || t - this.last > 1.5) {
      // From another place of the film: what still glows then is lit again.
      if (t < this.last) land.reset();
      const from = Math.max(FILM.opens, t - GLOW.war);
      land.advance(clock.tickAt(from), from);
      for (let s = from; s < t; s += 1 / FILM.fps) {
        land.advance(clock.tickAt(s), s);
      }
    }
    land.advance(clock.tickAt(t), t);
    land.cool(t);
    this.last = t;
  }

  /** Where the camera is: the whole world, or on its way to a place. */
  private viewAt(t: number): View {
    const { home, camera } = this.play.script;
    let near = 0;
    let at = { x: LAND_COLS / 2, y: MAP / 2 };
    if (home !== null && t < FILM.opens + 1.6) {
      near = 1 - soft((t - FILM.opens + 0.5) / 1.9);
      at = home;
    }
    for (const c of camera) {
      if (t < c.from || t > c.to) continue;
      near = Math.min(
        soft((t - c.from) / CAMERA.goes),
        soft((c.to - t) / CAMERA.returns),
      );
      at = c;
    }
    return this.closeTo(at, CAMERA.near ** near);
  }

  private closeTo(at: { x: number; y: number }, z: number): View {
    // The place goes to the middle in a straight line.
    const part = (1 - 1 / z) / (1 - 1 / CAMERA.near);
    const [w, h] = [W / z, MAP / z];
    const cx = LAND_COLS / 2 + (at.x - LAND_COLS / 2) * part;
    const cy = MAP / 2 + (at.y - MAP / 2) * part;
    return {
      x: Math.max(0, Math.min(LAND_COLS - w, cx - w / 2)),
      y: Math.max(0, Math.min(LAND_ROWS - h, cy - h / 2)),
      z,
    };
  }

  private map({ x, y, z }: View): void {
    const { px } = this.pen;
    const { far, near } = this.land;
    if (z < 1.001) {
      px.set(far.subarray(0, W * MAP));
      return;
    }
    const { across } = this;
    // A pixel of the picture shows one of the map, whole, at any distance.
    const isNear = z > 1.25;
    const per = isNear ? 2 : 1;
    const from = isNear ? near : far;
    const wide = LAND_COLS * per;
    if (z > CAMERA.near - 0.001 && isNear) {
      const [x0, y0] = [Math.round(x * 2), Math.round(y * 2)];
      for (let r = 0; r < MAP; r++) {
        const at = (y0 + r) * wide + x0;
        px.set(from.subarray(at, at + W), r * W);
      }
      return;
    }
    for (let i = 0; i < W; i++) {
      across[i] = Math.min(wide - 1, Math.floor((x + (i + 0.5) / z) * per));
    }
    for (let r = 0, i = 0; r < MAP; r++) {
      const row = Math.floor((y + (r + 0.5) / z) * per) * wide;
      for (let c = 0; c < W; c++, i++) px[i] = from[row + across[c]];
    }
  }

  /** The land that has just changed hands. */
  private glows(view: View, t: number): void {
    const { lit, war, glowing } = this.land;
    const { px } = this.pen;
    const { x, y, z } = view;
    for (const cell of glowing) {
      const isWar = war[cell] !== 0;
      const part = (t - lit[cell]) / (isWar ? GLOW.war : GLOW.peace);
      if (part >= 1 || part < 0) continue;
      const col = cell % LAND_COLS;
      const row = (cell - col) / LAND_COLS;
      const x0 = Math.max(0, Math.round((col - x) * z));
      const x1 = Math.min(W, Math.round((col + 1 - x) * z));
      const y0 = Math.max(0, Math.round((row - y) * z));
      const y1 = Math.min(MAP, Math.round((row + 1 - y) * z));
      if (x1 <= x0 || y1 <= y0) continue;
      const { c, a } = glow(part, isWar);
      for (let r = y0; r < y1; r++) {
        for (let i = r * W + x0; i < r * W + x1; i++)
          px[i] = mixed(px[i], c, a);
      }
    }
  }

  private fires(view: View, t: number): void {
    const { pen } = this;
    const { bombs, battles } = this.play.script;
    const on = (x: number, y: number) => ({
      x: (x - view.x) * view.z,
      y: (y - view.y) * view.z,
    });
    const cells = {
      x: LAND_COLS / this.play.script.map.w,
      y: LAND_ROWS / this.play.script.map.h,
    };
    const falls: { x: number; y: number; at: number; n: number }[] = [];
    for (const [n, b] of bombs.entries()) {
      if (t < b.at || t > b.at + 5) continue;
      const more = b.moment.more ?? [];
      const places = [[b.x, b.y]];
      for (let i = 0; i + 1 < more.length; i += 2) {
        places.push([more[i] * cells.x, more[i + 1] * cells.y]);
      }
      const reach = this.reachOf(b.moment);
      for (const [i, [x, y]] of places.entries()) {
        const at = b.at + (i * 0.7) / Math.max(12, places.length);
        const p = on(x, y);
        falls.push({ ...p, at, n: n * 64 + i });
        scorch(pen, p.x, p.y, reach * view.z, t - at, n * 64 + i);
      }
    }
    for (const [n, b] of battles.entries()) {
      if (t < b.from || t > b.to) continue;
      const p = on(b.x, b.y);
      const spread = (4 + 8 * b.power) * view.z;
      sparks(pen, p.x, p.y, spread, b.power, b.moment.sea, t, n);
    }
    for (const f of falls) {
      const b = bombs[f.n >> 6];
      const reach = this.reachOf(b.moment) * view.z;
      blast(pen, f.x, f.y, b.moment.kind, reach, t - f.at, f.n);
    }
  }

  /** Cells of the land log a bomb reaches. */
  private reachOf(bomb: BombMoment): number {
    const { great, ...of } = BLAST;
    const isGreat = this.play.script.stars.some(
      (s) => s.moment === bomb && s.close,
    );
    return of[bomb.kind].reach * (isGreat && bomb.kind !== "mirv" ? great : 1);
  }

  /** Where great clouds stand in the picture, and how much they hide. */
  private clouds(view: View, t: number): (Box & { hides: number })[] {
    const found: (Box & { hides: number })[] = [];
    for (const b of this.play.script.bombs) {
      const { lasts } = BLAST[b.moment.kind];
      const age = t - b.at;
      if (age < -0.2 || age > lasts || b.moment.kind === "mirv") continue;
      const r = this.reachOf(b.moment) * view.z;
      if (r < 14) continue;
      const x = (b.x - view.x) * view.z;
      const y = (b.y - view.y) * view.z;
      const up = b.moment.kind === "hydrogen" ? 1.55 : 0.9;
      found.push({
        x0: x - r * 0.95,
        x1: x + r * 0.95,
        y0: y - r * up,
        y1: y + r * 0.6,
        hides: Math.min(soft((age + 0.2) / 0.25), soft((lasts - age) / 0.5)),
      });
    }
    return found;
  }

  // ------------------------------------------------------------- the names

  private sampleAt(t: number): { a: Sample; b: Sample; k: number } | null {
    const { samples } = this.history;
    if (samples.length === 0) return null;
    const at = Math.max(0, (t - FILM.opens) / SAMPLE_S);
    const i = Math.min(samples.length - 1, Math.floor(at));
    const j = Math.min(samples.length - 1, i + 1);
    return { a: samples[i], b: samples[j], k: i === j ? 0 : at - i };
  }

  /** The great countries' names, where they have the room for it. */
  private names(
    view: View,
    t: number,
    taken: Box[] = this.titleBoxes(view, t),
    /** Where they must hold; without it they may be cut by the edges. */
    frame: Box | null = null,
  ): void {
    const now = this.sampleAt(t);
    if (now === null) return;
    const { play, pen } = this;
    const { a, b, k } = now;
    const comes = soft((t - FILM.opens - 0.4) / 0.6);
    const clouds = this.clouds(view, t);
    const order = [...a.has.map(([id]) => id)].sort(
      (p, q) => Number(q === play.me) - Number(p === play.me),
    );
    for (const id of order) {
      const spot = a.spots.get(id);
      const actor = play.actors.get(id);
      if (spot === undefined || actor === undefined) continue;
      const isMine = id === play.me;
      const next = b.spots.get(id) ?? spot;
      const x = (spot.x + (next.x - spot.x) * k - view.x) * view.z;
      const y = (spot.y + (next.y - spot.y) * k - view.y) * view.z;
      const write = this.fits(actor.name, spot, view.z, isMine);
      if (write === null) continue;
      const [w, h] = [write.w, write.base];
      const top = y - h / 2;
      const box = {
        x0: x - w / 2 - 4,
        x1: x + w / 2 + 4,
        y0: top - 3,
        y1: top + h + 3,
      };
      if (box.x1 < 0 || box.x0 > W || box.y0 < 2 || box.y1 > MAP - 4) continue;
      if (frame !== null && !within(frame, box)) continue;
      if (taken.some((o) => touch(o, box))) continue;
      taken.push(box);
      let shows = comes * (b.spots.has(id) ? 1 : 1 - k);
      for (const c of clouds) if (touch(c, box)) shows *= 1 - c.hides;
      pen.text(write, x, top + h, {
        color: isMine ? CHAMPAGNE : PALE,
        alpha: shows,
        edge: true,
        from: 0,
      });
    }
  }

  /** The largest letters a country has room for; the player's name always
   *  finds some. */
  private fits(
    name: string,
    spot: { room: number[] },
    z: number,
    mine: boolean,
  ): Mask | null {
    for (const [face, high] of [
      ["great", 18],
      ["text", 12],
    ] as const) {
      const mask = this.letters.mask(name, face);
      let i = 0;
      while (i < HEIGHTS.length - 1 && HEIGHTS[i] * z < high + 2) i++;
      const room = spot.room[i] * z * 2;
      // Letters may lean a little over the border.
      if (room >= mask.w * (face === "great" ? 1.05 : 0.86)) return mask;
    }
    return mine ? this.letters.mask(name, "text") : null;
  }

  // ------------------------------------------------------------ the titles

  private titleNow(t: number) {
    const { stars } = this.play.script;
    for (const [i, star] of stars.entries()) {
      const age = t - star.at;
      const map = this.play.words.stars[i].map;
      if (map === null) continue;
      if (age < TITLE.comes || age > TITLE.stays + TITLE.leaves) continue;
      return { star, age, map };
    }
    return null;
  }

  private placeOfTitle(view: View, x: number, y: number, wide: number) {
    const px = (x - view.x) * view.z;
    const py = (y - view.y) * view.z;
    const half = wide / 2 + 8;
    const over = 20 + 14 * (view.z - 1);
    return {
      x: Math.max(half, Math.min(W - half, px)),
      // Under the place when there is no room over it.
      y: py - over - 56 < 4 ? py + over + 46 : py - over,
    };
  }

  private titleBoxes(view: View, t: number) {
    const now = this.titleNow(t);
    if (now === null) return [];
    const great = this.letters.mask(now.map[1], "title");
    const at = this.placeOfTitle(view, now.star.x, now.star.y, great.w);
    const small = this.letters.mask(now.map[0], "great");
    const half = Math.max(great.w, small.w) / 2 + 6;
    return [{ x0: at.x - half, x1: at.x + half, y0: at.y - 60, y1: at.y + 5 }];
  }

  /** A battle's name over where it is fought. */
  private titles(view: View, t: number): void {
    const now = this.titleNow(t);
    if (now === null) return;
    const { star, age, map } = now;
    const small = this.letters.mask(map[0], "great");
    const great = this.letters.mask(map[1], "title");
    const at = this.placeOfTitle(view, star.x, star.y, great.w);
    const leaves = 1 - clamp((age - TITLE.stays) / TITLE.leaves);
    const color = star.mine ? CHAMPAGNE : PALE;
    // Higher over a capital with an accent.
    const up = ACCENT.test(map[1].toLocaleUpperCase()) ? 6 : 0;
    this.pen.text(small, at.x, at.y - 32 - up, {
      color: PALE,
      edge: true,
      from: 0,
      alpha: leaves,
      open: soft((age - TITLE.comes) / 0.3),
    });
    this.pen.text(great, at.x, at.y, {
      color,
      edge: true,
      from: 0,
      alpha: leaves,
      open: soft(age / 0.35),
    });
  }

  private opening(t: number): void {
    const gone = soft((t - FILM.opens + 0.35) / 0.4);
    if (gone >= 1) return;
    const { pen, letters, play } = this;
    const { title, under } = play.words;
    // The first map waits in the half-light.
    const shade = 0.42 * (1 - gone);
    for (let i = 0; i < W * MAP; i++) pen.px[i] = mixed(pen.px[i], INK, shade);
    const cy = MAP / 2;
    const open = soft((t - 0.15) / 0.55);
    const look: Look = {
      color: CHAMPAGNE,
      edge: true,
      from: 0,
      alpha: 1 - gone,
    };
    pen.text(letters.mask(title, "title"), W / 2, cy + 12, {
      ...look,
      open,
      times: 2,
    });
    pen.text(letters.mask(under, "great"), W / 2, cy + 52, {
      ...look,
      color: PALE,
      open: soft((t - 0.5) / 0.5),
    });
    pen.text(letters.mask(play.words.game, "great"), W / 2, cy - 58, {
      ...look,
      color: PALE,
      open: soft((t - 0.05) / 0.4),
    });
  }

  /** The map itself, as it stands on the screen, comes through the film's
   *  (it is under this sheet: FilmShow.ts). */
  private lastChord(t: number): void {
    const part = (t - FILM.chord) / 0.7;
    if (part <= 0) return;
    const { px } = this.pen;
    const { far } = this.land;
    for (let y = 0, i = 0; y < MAP; y++) {
      for (let x = 0; x < W; x++, i++) {
        // The line around the player's land stays.
        if (far[i] === MINE_PX) continue;
        if (FilmPen.sieve(x, y, part * 1.05)) px[i] = 0;
      }
    }
    this.gleam((t - FILM.chord - 0.5) / 1.5);
    // The names stay over it.
    this.names({ x: 0, y: 0, z: 1 }, t);
  }

  /** One ray of light goes over the land of whoever won. */
  private gleam(part: number): void {
    const { winner } = this.play;
    if (part <= 0 || part >= 1 || winner === 0) return;
    const { owner } = this.land;
    const front = part * (W + MAP + 80) - 40;
    for (let y = 0, i = 0; y < MAP; y++) {
      for (let x = 0; x < W; x++, i++) {
        if (owner[i] !== winner) continue;
        const off = Math.abs(x + y * 0.8 - front) / 34;
        if (off < 1 && FilmPen.sieve(x, y, 1.15 - off)) {
          this.pen.dot(x, y, PALE, 0.62);
        }
      }
    }
  }

  // ------------------------------------------------------- under the map

  private band(t: number): void {
    const { pen } = this;
    const ink = rgb(INK[0], INK[1], INK[2]);
    pen.px.fill(ink, W * MAP);
    for (let y = MAP - DUSK; y < MAP; y++) {
      const part = (y - MAP + DUSK + 1) / (DUSK + 1);
      for (let x = 0; x < W; x++) {
        if (FilmPen.sieve(x, y, part)) pen.px[y * W + x] = ink;
      }
    }
    this.shares(t);
    if (t >= FILM.chord) this.verdict(t);
    else {
      this.time(t);
      this.hero(t);
      this.caption(t);
    }
  }

  private time(t: number): void {
    const { pen, letters, play } = this;
    const tick = play.script.clock.tickAt(Math.min(t, FILM.chord));
    // Each digit keeps its place while the time runs.
    let x = BAR.x;
    for (const c of play.words.clock(tick)) {
      const wide = c === ":" ? 8 : 17;
      pen.text(letters.mask(c, "title"), x + wide / 2, 469, {
        color: CHAMPAGNE,
        from: 0,
      });
      x += wide;
    }
  }

  private flag(id: number, x: number): void {
    const actor = this.play.actors.get(id);
    if (actor === undefined) return;
    const { pen } = this;
    const { w, h, y } = FLAG;
    pen.box(x - 1, y - 1, x + w + 1, y + h + 1, [70, 56, 66]);
    const flag = actor.flag;
    if (flag === null) {
      pen.box(x, y, x + w, y + h, actor.fill);
      pen.box(x, y + h - Math.round(h / 3), x + w, y + h, actor.edge);
      return;
    }
    for (let r = 0; r < h; r++) {
      for (let c = 0; c < w; c++) {
        const i =
          (Math.floor(((r + 0.5) * flag.h) / h) * flag.w +
            Math.floor(((c + 0.5) * flag.w) / w)) *
          4;
        const [R, G, B, A] = flag.data.subarray(i, i + 4);
        if (A > 100) pen.dot(x + c, y + r, [R, G, B]);
      }
    }
  }

  /** The player: flag, name, rank and land. */
  private hero(t: number): void {
    const { pen, letters, play } = this;
    const { me } = play;
    const actor = play.actors.get(me);
    const now = this.sampleAt(t);
    if (actor === undefined || now === null) return;
    const flagAt = BAR.x + BAR.w - FLAG.w;
    this.flag(me, flagAt);
    const name = fitted(letters, actor.name, ["great", "text"], HERO);
    pen.text(name, flagAt - 12, LINES[0], { color: PALE, from: 1 });
    const place = now.a.has.findIndex(([id]) => id === me);
    if (place < 0 || t < FILM.opens) return;
    const cells = this.land.has.get(me) ?? 0;
    const line = `${play.words.rank(place + 1)} · ${play.words.share(cells / play.land)}`;
    pen.text(letters.mask(line, "great"), flagAt - 12, LINES[1], {
      color: CHAMPAGNE,
      from: 1,
    });
  }

  /** Where the words of a moment stand: between the time and the player. */
  private room(): { x: number; w: number } {
    const from = BAR.x + 5 * 17;
    const actor = this.play.actors.get(this.play.me);
    let to = BAR.x + BAR.w;
    if (actor !== undefined) {
      const { letters } = this;
      const name = fitted(letters, actor.name, ["great", "text"], HERO);
      const line = letters.mask("88e · 88 %", "great");
      to -= FLAG.w + 12 + Math.max(name.w, line.w);
    }
    return { x: (from + to) / 2, w: to - from - 36 };
  }

  private caption(t: number): void {
    const { stars } = this.play.script;
    for (const [i, star] of stars.entries()) {
      const age = t - star.at;
      if (age < 0 || age > CAPTION.stays) continue;
      const { title, line } = this.play.words.stars[i];
      const alpha = Math.min(
        clamp(age / CAPTION.fade + 0.2),
        clamp((CAPTION.stays - age) / CAPTION.fade),
      );
      const { x, w } = this.room();
      const faces: Face[] = ["title", "great", "text"];
      this.pen.text(fitted(this.letters, title, faces, w), x, LINES[0], {
        color: star.mine ? CHAMPAGNE : PALE,
        alpha,
        from: 0,
      });
      const under = fitted(this.letters, line, ["great", "text"], w);
      this.pen.text(under, x, LINES[1], { color: DIM, alpha, from: 0 });
    }
  }

  /** Who has how much of the world: the player first, then by size. */
  private shares(t: number): void {
    const { pen, play, letters } = this;
    pen.box(
      BAR.x - 1,
      BAR.y - 1,
      BAR.x + BAR.w + 1,
      BAR.y + BAR.h + 1,
      [52, 42, 52],
    );
    const now = this.sampleAt(Math.max(t, FILM.opens));
    if (now === null || t < FILM.opens) return;
    const [a, b] = [this.laid(now.a), this.laid(now.b)];
    // Each goes on until the next begins: no hole while two change places.
    const row = [...a].map(([id, p]) => {
      const q = b.get(id) ?? p;
      return { id, from: p[0] + (q[0] - p[0]) * now.k };
    });
    row.sort((p, q) => p.from - q.from);
    const full = (s: Map<number, [number, number]>) =>
      Math.max(0, ...[...s.values()].map(([, to]) => to));
    const end = full(a) + (full(b) - full(a)) * now.k;
    for (const [i, { id, from }] of row.entries()) {
      const x0 = BAR.x + from * BAR.w;
      const x1 = BAR.x + (row[i + 1]?.from ?? end) * BAR.w;
      if (x1 - x0 < 0.6) continue;
      const actor = play.actors.get(id);
      pen.box(x0, BAR.y, x1, BAR.y + BAR.h, actor?.fill ?? REST);
      // Lit along its top, as everything here.
      pen.box(x0, BAR.y, x1, BAR.y + 3, PALE, 0.22);
      pen.box(x1 - 1, BAR.y, x1, BAR.y + BAR.h, INK, 0.55);
      if (actor === undefined) continue;
      const name = letters.mask(actor.name, "great");
      if (name.w + 14 > x1 - x0) continue;
      pen.text(name, (x0 + x1) / 2, BAR.y + 22, {
        color: PALE,
        edge: true,
        from: 0,
      });
    }
    const mine = a.get(play.me);
    if (mine === undefined) return;
    const next = b.get(play.me) ?? mine;
    const x1 = BAR.x + (mine[1] + (next[1] - mine[1]) * now.k) * BAR.w;
    const wide = Math.max(3, x1 - BAR.x);
    pen.box(BAR.x - 1, BAR.y - 2, BAR.x + wide + 1, BAR.y, CHAMPAGNE);
    pen.box(
      BAR.x - 1,
      BAR.y + BAR.h,
      BAR.x + wide + 1,
      BAR.y + BAR.h + 2,
      CHAMPAGNE,
    );
  }

  private readonly rows = new Map<Sample, Map<number, [number, number]>>();
  /** From where to where of the bar each country goes, 0..1. */
  private laid(s: Sample): Map<number, [number, number]> {
    let row = this.rows.get(s);
    if (row !== undefined) return row;
    row = new Map();
    let x = 0;
    const { me, land } = this.play;
    const mine = s.has.find(([id]) => id === me);
    const others = s.has.filter(([id]) => id !== me);
    for (const [id, cells] of mine === undefined ? others : [mine, ...others]) {
      const wide = Math.min(1 - x, cells / land);
      row.set(id, [x, x + wide]);
      x += wide;
    }
    this.rows.set(s, row);
    return row;
  }

  private verdict(t: number): void {
    const { pen, letters, play } = this;
    const { words, winner, me } = play;
    const age = t - FILM.chord;
    const who = winner !== 0 ? winner : me;
    let x: number = BAR.x;
    if (play.actors.has(who)) {
      this.flag(who, x);
      x += FLAG.w + 14;
    }
    const right = BAR.x + BAR.w;
    const site = letters.mask(words.site, "great");
    const game = letters.mask(words.game, "title");
    pen.text(game, right, LINES[0], {
      color: PALE,
      from: 1,
      alpha: soft((age - 0.6) / 0.5),
    });
    pen.text(site, right, LINES[1], {
      color: CHAMPAGNE,
      from: 1,
      alpha: soft((age - 0.8) / 0.5),
    });
    const room = right - Math.max(site.w, game.w) - 24 - x;
    pen.text(
      fitted(letters, words.end.title, ["title", "great"], room),
      x,
      LINES[0],
      { color: CHAMPAGNE, open: soft(age / 0.4) },
    );
    if (words.end.lines.length === 0) return;
    // One line after the other, the last one to the end.
    const each = (FILM.length - FILM.chord) / words.end.lines.length;
    const n = Math.min(words.end.lines.length - 1, Math.floor(age / each));
    const since = age - n * each;
    const leaves = n < words.end.lines.length - 1 ? (each - since) / 0.25 : 1;
    pen.text(
      fitted(letters, words.end.lines[n], ["great", "text"], room),
      x,
      LINES[1],
      {
        color: PALE,
        alpha: Math.min(soft((since - 0.25) / 0.35), clamp(leaves)),
      },
    );
  }
}
