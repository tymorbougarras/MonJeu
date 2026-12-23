/**
 * SeasonsPass — the ground as the year leaves it (seasons/Soil.ts): mud after
 * the snow, rivers over their banks or run dry, woods on fire. It draws the
 * squares of the map that hold some, so a dry summer costs nothing.
 *
 * Under the armies, the borders and all that stands: it is the land itself.
 */

import {
  type ByHalf,
  type Climate,
  climateOf,
  SEASON_STEP,
  seasonAt,
  yearTickAt,
} from "@sovnation/engine-lib/game/Seasons";
import { withRamps } from "../effects/ramp";
import type { LaidArea } from "../seasons/Picture";
import { COMES, Laid, MOST_FUEL, Soil, SQUARE_TILES } from "../seasons/Soil";
import { type Ember, type Fire, spread } from "../seasons/Wildfire";
import { effectPixel } from "../utils/EffectPixel";
import {
  createProgram,
  createTexture2D,
  shaderSrc,
  uniformsOf,
} from "../utils/GlUtils";
import { type Seasons, setSeasons, withSeasons } from "../utils/Season";
import { type Daylight, lightAt } from "../utils/SunPosition";
import { TILE_DEFINES } from "../utils/TileCodec";
import type { EffectLevel } from "./EffectsPass";

import groundFragSrc from "../shaders/seasons/ground.frag.glsl?raw";
import groundVertSrc from "../shaders/seasons/ground.vert.glsl?raw";
import laidSrc from "../shaders/seasons/laid.glsl?raw";
import smokeFragSrc from "../shaders/seasons/smoke.frag.glsl?raw";
import sieveSrc from "../shaders/sky/sieve.glsl?raw";

const FLOATS = 4;
/** Steps of the light of day: a new one is a new picture to send. */
const DAY_STEPS = 48;
/** Cells that something comes over or leaves in one frame, and rows of the map
 *  read in one: the monsoon covers half a continent, a slow PC has a few
 *  milliseconds to spare. */
const EACH_FRAME = 600;
const ROWS_EACH_FRAME = 8;
/** Fires go on and mud creeps this often, seconds. */
const BEAT = 1;
/** The squares are gathered again this often, or at the next beat when one of
 *  them got or lost something: smoke clears, the light of day turns. */
const LOOKS = 4;
/** They are those of the mud a little ahead, in degrees of frost, so that it
 *  creeps for a while without new ones. */
const AHEAD = 4;
/** Seconds a place is in flames, and until it smokes no more. */
const BURNS = 4;
const SMOKES = 20;
/** Seconds its ashes stay once a fire is over: the clock of a cell comes round
 *  after 256, the fire itself included. */
const ASHES = 120;
/** What hides thirsty ground: trees that close, 0..1, and not mere grass. */
const WOODED = 0.5;
/** The tallest flame, drawn pixels. */
const HIGH = 9;
/** How far down the wind smoke is seen, tiles: to the right and up. */
const SMOKE_REACH = 14;
/** Not a trace of mud from so far, pixels a tile. */
const FROM_ZOOM = 0.6;
/** Cracks in dry land show from here on. */
const CRACKS_FROM = 4;
/** A map without mud. */
const NONE: ByHalf = [-1, -1];

export interface Sight {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** The mud at this tick, eased from one step of the season to the next like
 *  the snow (utils/Season.ts): the engine's or a little more, never less. */
export function mudAt(ticks: number, shift = 0): ByHalf {
  // Nothing comes before a game begins.
  const before = seasonAt(Math.max(0, ticks - SEASON_STEP), shift).mud;
  const now = seasonAt(ticks, shift).mud;
  const after = seasonAt(ticks + SEASON_STEP, shift).mud;
  const along = (yearTickAt(ticks, shift) % SEASON_STEP) / SEASON_STEP;
  const of = (half: 0 | 1) =>
    Math.max(
      before[half] + (now[half] - before[half]) * along,
      now[half] + (after[half] - now[half]) * along,
    );
  return [of(0), of(1)];
}

/** Squares of the map to draw, with the light of day on each and what kinds
 *  of things lie there. */
class Squares {
  private readonly places: WebGLBuffer;
  private readonly vao: WebGLVertexArrayObject;
  private data = new Float32Array(64 * FLOATS);
  /** What the graphics card was given last. */
  private sent = new Float32Array(0);
  private count = 0;
  /** What was in view last, and whether any of them was: null once they
   *  change. */
  private seen: (Sight & { any: boolean }) | null = null;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    quad: WebGLBuffer,
  ) {
    this.places = gl.createBuffer()!;
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.places);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, FLOATS * 4, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);
  }

  set(
    squares: ReadonlySet<number>,
    across: number,
    light: (x: number, y: number) => number,
    kindsOf: (square: number) => number,
  ): void {
    this.count = squares.size;
    this.seen = null;
    if (this.count === 0) return;
    if (this.count * FLOATS > this.data.length) {
      this.data = new Float32Array(this.count * 2 * FLOATS);
    }
    let o = 0;
    for (const n of squares) {
      const x = (n % across) * SQUARE_TILES;
      const y = Math.floor(n / across) * SQUARE_TILES;
      this.data[o++] = x;
      this.data[o++] = y;
      const day = light(x + SQUARE_TILES / 2, y + SQUARE_TILES / 2);
      this.data[o++] = Math.round(day * DAY_STEPS) / DAY_STEPS;
      this.data[o++] = kindsOf(n);
    }
    const { data, sent } = this;
    if (sent.length === o && sent.every((v, i) => v === data[i])) return;
    this.sent = data.slice(0, o);
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.places);
    gl.bufferData(gl.ARRAY_BUFFER, this.data, gl.DYNAMIC_DRAW, 0, o);
  }

  inView(view: Sight): boolean {
    if (this.count === 0) return false;
    const { seen } = this;
    if (
      seen !== null &&
      seen.minX === view.minX &&
      seen.minY === view.minY &&
      seen.maxX === view.maxX &&
      seen.maxY === view.maxY
    ) {
      return seen.any;
    }
    const { minX, minY, maxX, maxY } = view;
    const any = this.anyIn(view);
    this.seen = { minX, minY, maxX, maxY, any };
    return any;
  }

  private anyIn(view: Sight): boolean {
    for (let o = 0; o < this.count * FLOATS; o += FLOATS) {
      const x = this.data[o];
      const y = this.data[o + 1];
      if (
        x < view.maxX &&
        x + SQUARE_TILES > view.minX &&
        y < view.maxY &&
        y + SQUARE_TILES > view.minY
      ) {
        return true;
      }
    }
    return false;
  }

  draw(): void {
    const { gl } = this;
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    this.gl.deleteBuffer(this.places);
    this.gl.deleteVertexArray(this.vao);
  }
}

/** What lies on the ground, for those who draw over it (laid.glsl). */
export interface LaidPicture {
  readonly picture: WebGLTexture;
  /** Seconds of the game, as the shader counts them. */
  readonly second: number;
}

/** An area and which of its cells were really laid. */
interface HeldArea extends LaidArea {
  readonly held: number[];
}

/** An area that comes, or that goes from the second `goes` on. */
interface Job {
  readonly area: HeldArea;
  readonly goes: number | null;
  /** Cells seen to. */
  done: number;
}

/** The trees, as those who draw them know them; places in tiles. */
export interface Woods {
  /** What a fire finds there: 0 bare ground, 1 a thick wood. */
  burnable(x: number, y: number): number;
  /** The fire got there at that second: they burn, fall, and grow again. */
  burn(x: number, y: number, radius: number, second: number): void;
}

export class SeasonsPass {
  private readonly ground: WebGLProgram;
  private readonly smoke: WebGLProgram;
  private readonly groundAt: ReturnType<typeof uniformsOf>;
  private readonly smokeAt: ReturnType<typeof uniformsOf>;
  private readonly quad: WebGLBuffer;
  private readonly changed: Squares;
  private readonly smoking: Squares;
  private laid: WebGLTexture;
  /** Whether it is the whole map's: it is only made once it is needed. */
  private whole = false;
  private readonly climate: Climate;
  private readonly soil: Soil;
  private readonly hasLand: (cx: number, cy: number) => boolean;
  private readonly areas = new Map<string, HeldArea>();
  private readonly jobs: Job[] = [];
  /** How many of the areas are over each cell. */
  private covers: Uint8Array | null = null;
  /** How many embers of each fire have caught, and when all is forgotten. */
  private readonly fires = new Map<
    number,
    { over: number; embers: Ember[]; lit: number }
  >();
  private beatAt = -Infinity;
  /** Whether the ground is still to be told of the season: once a beat. */
  private stale = true;
  private looked = -Infinity;
  private year = -1;
  /** The squares with mud, and the levels they were found for. */
  private muddy: number[] = [];
  private mud: ByHalf | null = null;
  /** Whether snow is melting somewhere. */
  private thaws = false;
  private levels = "";
  /** Whether there is a flood, or a fire, somewhere. */
  private covered = false;
  /** The soil's version when the squares were last looked at. */
  private version = -1;
  private level: EffectLevel = "full";
  private lively = true;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly mapW: number,
    private readonly mapH: number,
    /** The engine's bytes, a texel to a tile (R8UI). */
    private readonly terrain: WebGLTexture,
    /** The same, to read. */
    terrainAt: Uint8Array,
    /** Who holds each tile (R16UI). */
    private readonly tiles: WebGLTexture,
    /** What grows on the ground, and burns with it. */
    private readonly woods: Woods,
  ) {
    this.climate = climateOf({ width: () => mapW, height: () => mapH });
    this.hasLand = (cx, cy) => {
      const x = cx * 2;
      const y = cy * 2;
      const right = Math.min(mapW - 1, x + 1);
      const below = Math.min(mapH - 1, y + 1) * mapW;
      return (
        ((terrainAt[y * mapW + x] |
          terrainAt[y * mapW + right] |
          terrainAt[below + x] |
          terrainAt[below + right]) &
          128) !==
        0
      );
    };
    this.soil = new Soil(this.climate, this.hasLand);
    const source = (text: string) =>
      shaderSrc(
        withSeasons(withRamps(text))
          .replace("#include_sieve", sieveSrc)
          .replace("#include_laid", laidSrc),
        {
          SQUARE_TILES,
          COMES,
          BURNS,
          SMOKES,
          SMOKE_REACH,
          HIGH,
          OWNER_MASK: TILE_DEFINES.OWNER_MASK,
        },
      );
    const vert = source(groundVertSrc);
    this.ground = createProgram(
      gl,
      vert,
      source(groundFragSrc),
      "SeasonsPass.ground",
    );
    this.smoke = createProgram(
      gl,
      vert,
      source(smokeFragSrc),
      "SeasonsPass.smoke",
    );
    this.groundAt = uniformsOf(gl, this.ground);
    this.smokeAt = uniformsOf(gl, this.smoke);
    for (const [program, at] of [
      [this.ground, this.groundAt],
      [this.smoke, this.smokeAt],
    ] as const) {
      gl.useProgram(program);
      gl.uniform1i(at("uLaid"), 0);
      gl.uniform1i(at("uTerrain"), 1);
      gl.uniform1i(at("uTiles"), 3);
    }
    this.laid = this.picture(1, 1, new Uint8Array(2));
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    this.changed = new Squares(gl, this.quad);
    this.smoking = new Squares(gl, this.quad);
  }

  private picture(width: number, height: number, data: Uint8Array | null) {
    const { gl } = this;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    return createTexture2D(gl, {
      width,
      height,
      internalFormat: gl.RG8,
      format: gl.RG,
      type: gl.UNSIGNED_BYTE,
      data,
      filter: gl.NEAREST,
    });
  }

  setLevel(level: EffectLevel): void {
    this.level = level;
    this.looked = -Infinity;
  }

  /** Whether water and fire may move. */
  setLively(lively: boolean): void {
    this.lively = lively;
  }

  /** All that lies on the ground and burns now: what is new comes, what is
   *  no longer there goes. */
  set(
    areas: readonly LaidArea[],
    fires: readonly Fire[],
    second: number,
  ): void {
    // What comes goes first in the line: ground under both stays under.
    for (const a of areas) {
      if (this.areas.has(a.key)) continue;
      const area = { ...a, held: [] };
      this.areas.set(a.key, area);
      this.jobs.push({ area, done: 0, goes: null });
    }
    const now = new Set(areas.map((a) => a.key));
    for (const [key, area] of this.areas) {
      if (now.has(key)) continue;
      this.areas.delete(key);
      this.jobs.push({ area, done: 0, goes: second });
    }
    for (const f of fires) {
      if (this.fires.has(f.id)) continue;
      const embers = spread(f, this.climate, this.hasLand, (x, y) =>
        this.woods.burnable(x, y),
      );
      this.fires.set(f.id, { over: f.until + ASHES, embers, lit: 0 });
    }
    this.looked = -Infinity;
  }

  /** From now on floods spare these cells, and no other. */
  keep(cells: ReadonlySet<number>): void {
    this.soil.keep(cells);
  }

  /** Some of what is to come or to go, a frame's worth. */
  private work(): void {
    const { soil } = this;
    let left = EACH_FRAME;
    while (left > 0 && this.jobs.length > 0) {
      const job = this.jobs[0];
      const { area, goes } = job;
      const from = goes === null ? area.cells : area.held;
      const some = from.slice(job.done, job.done + left);
      left -= some.length;
      job.done += some.length;
      this.covers ??= new Uint8Array(this.climate.width * this.climate.height);
      const { covers } = this;
      if (goes === null) {
        const cells = area.open ? some.filter((c) => !this.wooded(c)) : some;
        for (const c of cells) {
          covers[c]++;
          area.held.push(c);
        }
        this.lay(area.what, cells, area.since);
      } else {
        // A bank may be under two floods at once.
        soil.lift(
          some.filter((c) => --covers[c] === 0),
          goes,
        );
      }
      if (job.done >= from.length) this.jobs.shift();
    }
  }

  /** The fires go on: what they reach catches, old ashes are let go. */
  private burn(second: number): void {
    for (const [id, f] of this.fires) {
      if (second >= f.over) {
        this.soil.lift(
          f.embers
            .map((e) => e.cell)
            .filter((c) => this.soil.at(c) === Laid.Fire),
          second,
        );
        this.fires.delete(id);
        continue;
      }
      while (f.lit < f.embers.length && f.embers[f.lit].second <= second) {
        const e = f.embers[f.lit++];
        this.lay(Laid.Fire, [e.cell], e.second);
        const { width } = this.climate;
        const x = e.cell % width;
        const y = (e.cell - x) / width;
        this.woods.burn(x * 2 + 1, y * 2 + 1, 1, Math.max(0, e.second));
      }
    }
  }

  private wooded(cell: number): boolean {
    const x = cell % this.climate.width;
    const y = (cell - x) / this.climate.width;
    return this.woods.burnable(x * 2 + 1, y * 2 + 1) > WOODED;
  }

  /** Something comes over these cells of the climate. */
  lay(what: Laid, cells: Iterable<number>, second: number): void {
    const { width } = this.climate;
    this.soil.lay(what, cells, Math.max(0, second), (cell) => {
      const x = cell % width;
      const y = (cell - x) / width;
      return Math.round(this.woods.burnable(x * 2 + 1, y * 2 + 1) * MOST_FUEL);
    });
  }

  /** What floods and fires there are; null without any, or from afar. Made
   *  anew at times: ask for it at each frame. */
  laidOver(zoom: number, second: number): LaidPicture | null {
    if (!this.covered || zoom < FROM_ZOOM) return null;
    return { picture: this.laid, second: second % 256 };
  }

  /** What lies on a tile. */
  at(x: number, y: number): Laid {
    const { width } = this.climate;
    return this.soil.at((y >> 1) * width + (x >> 1));
  }

  /** The land itself, under the armies and the borders. `zoom`: screen pixels
   *  a tile. `mud`: null in a game without seasons; asked for now and then. */
  drawGround(
    camera: Float32Array,
    zoom: number,
    view: Sight,
    second: number,
    seasons: Seasons,
    mud: () => ByHalf | null,
    light: Daylight,
  ): void {
    const { gl, soil, groundAt: at } = this;
    if (this.jobs.length > 0) {
      this.work();
      if (this.jobs.length === 0) this.looked = -Infinity;
    }
    if (soil.cells !== null) soil.settle(second, EACH_FRAME);
    if (this.thaws && soil.chart(ROWS_EACH_FRAME)) this.looked = -Infinity;
    if (
      this.looked === -Infinity ||
      Math.abs(second - this.beatAt) >= BEAT ||
      // The test panel moves the calendar in a game that stands still.
      Math.abs(seasons.year - this.year) > 0.002
    ) {
      this.beatAt = second;
      this.stale = true;
      this.year = seasons.year;
      this.burn(second);
      this.mud = mud();
      if (
        this.findMud(seasons) ||
        soil.version !== this.version ||
        Math.abs(second - this.looked) >= LOOKS
      ) {
        this.version = soil.version;
        this.looked = second;
        this.look(second, light);
      }
    }
    if (zoom < FROM_ZOOM || !this.changed.inView(view)) return;
    if (soil.changed !== null) this.send();
    this.begin(this.ground, at, camera, zoom, second);
    gl.uniform1f(at("uFine"), zoom >= CRACKS_FROM ? 1 : 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.terrain);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.tiles);
    if (this.stale) {
      this.stale = false;
      const levels = this.mud ?? NONE;
      gl.uniform2f(at("uMud"), levels[0], levels[1]);
      setSeasons(gl, at, seasons, 2, this.laid);
    } else {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, seasons.frost ?? this.laid);
    }
    this.changed.draw();
    gl.activeTexture(gl.TEXTURE0);
  }

  /** The smoke of what burns, over all that stands. */
  drawSmoke(
    camera: Float32Array,
    zoom: number,
    view: Sight,
    second: number,
  ): void {
    if (zoom < FROM_ZOOM || !this.smoking.inView(view)) return;
    this.begin(this.smoke, this.smokeAt, camera, zoom, second);
    this.smoking.draw();
  }

  private begin(
    program: WebGLProgram,
    at: ReturnType<typeof uniformsOf>,
    camera: Float32Array,
    zoom: number,
    second: number,
  ): void {
    const { gl } = this;
    gl.useProgram(program);
    gl.uniformMatrix3fv(at("uCamera"), false, camera);
    gl.uniform1f(at("uPixel"), effectPixel(zoom));
    gl.uniform1f(at("uSecond"), second % 256);
    const time = this.lively ? (performance.now() / 1000) % 3600 : 0;
    gl.uniform1f(at("uTime"), time);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.laid);
  }

  /** The squares where snow melted; whether they are others than before. */
  private findMud({ snow, frost }: Seasons): boolean {
    const { mud } = this;
    // The engine slows armies there, but a PC that can't afford it is told by
    // the words on the screen only.
    this.thaws =
      mud !== null &&
      frost !== null &&
      this.level !== "least" &&
      (mud[0] > snow[0] || mud[1] > snow[1]);
    const from = snow.map((s) => Math.floor(s / AHEAD) * AHEAD);
    const to = (mud ?? NONE).map((m) => Math.ceil(m / AHEAD) * AHEAD);
    const levels = this.thaws
      ? [...from, ...to, this.soil.charted].join(" ")
      : "";
    if (levels === this.levels) return false;
    this.levels = levels;
    this.muddy = this.thaws
      ? this.soil.between([from[0], from[1]], [to[0], to[1]])
      : [];
    return true;
  }

  /** Gathers the squares that hold some of it. */
  private look(second: number, light: Daylight): void {
    const { soil } = this;
    const burning = soil.burning(second, SMOKES);
    const lit = (x: number, y: number) =>
      lightAt(light, x / this.mapW, y / this.mapH);
    const squares = new Set([...this.muddy, ...soil.held.keys()]);
    // Flames go past the top of their square.
    const licked = new Set<number>();
    for (const n of burning) if (n >= soil.across) licked.add(n - soil.across);
    for (const n of licked) squares.add(n);
    const fire = 1 << Laid.Fire;
    const covers = fire | (1 << Laid.Flood);
    this.covered = [...soil.held.keys()].some((n) => soil.kindsOf(n) & covers);
    this.changed.set(
      squares,
      soil.across,
      lit,
      (n) => soil.kindsOf(n) | (licked.has(n) ? fire : 0),
    );
    // Smoke goes past the square that burns, to the right and up.
    const smoky = new Set<number>();
    if (this.level !== "least" && this.lively) {
      for (const n of burning) {
        const right = (n + 1) % soil.across === 0 ? 0 : 1;
        for (const m of [n, n + right]) {
          smoky.add(m);
          if (m >= soil.across) smoky.add(m - soil.across);
        }
      }
    }
    this.smoking.set(smoky, soil.across, lit, () => fire);
  }

  /** The cells changed since last time. */
  private send(): void {
    const { gl, soil } = this;
    const { width, height } = this.climate;
    const cells = soil.cells!;
    const [left, top, right, bottom] = soil.changed!;
    soil.changed = null;
    if (!this.whole) {
      // Bare to begin with: only what changed is sent.
      this.whole = true;
      gl.deleteTexture(this.laid);
      this.laid = this.picture(width, height, null);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.laid);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, width);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, left);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, top);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      left,
      top,
      right - left,
      bottom - top,
      gl.RG,
      gl.UNSIGNED_BYTE,
      cells,
    );
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
  }

  dispose(): void {
    const { gl } = this;
    gl.deleteProgram(this.ground);
    gl.deleteProgram(this.smoke);
    gl.deleteTexture(this.laid);
    gl.deleteBuffer(this.quad);
    this.changed.dispose();
    this.smoking.dispose();
  }
}
