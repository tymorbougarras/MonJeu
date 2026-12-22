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
/** The squares are looked at again this often, seconds. */
const LOOKS = 1;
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
  private count = 0;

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
      this.data[o++] = light(x + SQUARE_TILES / 2, y + SQUARE_TILES / 2);
      this.data[o++] = kindsOf(n);
    }
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.places);
    gl.bufferData(gl.ARRAY_BUFFER, this.data, gl.DYNAMIC_DRAW, 0, o);
  }

  inView(view: Sight): boolean {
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
  private areas: ReadonlyMap<string, LaidArea> = new Map();
  /** How many embers of each fire have caught, and when all is forgotten. */
  private readonly fires = new Map<
    number,
    { over: number; embers: Ember[]; lit: number }
  >();
  private looked = -Infinity;
  private year = -1;
  /** The squares with mud, and the levels they were found for. */
  private muddy: number[] = [];
  private levels = "";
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

  private picture(width: number, height: number, data: Uint8Array) {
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
    const { soil } = this;
    const known = this.areas;
    this.areas = new Map(areas.map((a) => [a.key, a]));
    const gone = [...known.values()].filter((a) => !this.areas.has(a.key));
    if (gone.length > 0) {
      // A bank may be under two floods at once.
      const still = new Set(areas.flatMap((a) => a.cells));
      for (const a of gone) {
        soil.lift(
          a.cells.filter((c) => !still.has(c)),
          second,
        );
      }
    }
    for (const a of areas) {
      if (known.has(a.key)) continue;
      const cells = a.open ? a.cells.filter((c) => !this.wooded(c)) : a.cells;
      this.lay(a.what, cells, a.since);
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

  /** What lies on a tile. */
  at(x: number, y: number): Laid {
    const { width } = this.climate;
    return this.soil.at((y >> 1) * width + (x >> 1));
  }

  /** The land itself, under the armies and the borders. `zoom`: screen pixels
   *  a tile. `mud`: null in a game without seasons. */
  drawGround(
    camera: Float32Array,
    zoom: number,
    view: Sight,
    second: number,
    seasons: Seasons,
    mud: ByHalf | null,
    light: Daylight,
  ): void {
    const { gl, soil, groundAt: at } = this;
    // The test panel moves the calendar in a game that stands still.
    if (
      Math.abs(second - this.looked) >= LOOKS ||
      Math.abs(seasons.year - this.year) > 0.002
    ) {
      this.looked = second;
      this.year = seasons.year;
      this.burn(second);
      soil.settle(second);
      this.look(second, seasons, mud, light);
    }
    if (zoom < FROM_ZOOM || !this.changed.inView(view)) return;
    if (soil.changed !== null) this.send();
    this.begin(this.ground, at, camera, zoom, second);
    const levels = mud ?? NONE;
    gl.uniform2f(at("uMud"), levels[0], levels[1]);
    gl.uniform1f(at("uFine"), zoom >= CRACKS_FROM ? 1 : 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.terrain);
    gl.uniform1i(at("uTerrain"), 1);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.tiles);
    gl.uniform1i(at("uTiles"), 3);
    setSeasons(gl, at, seasons, 2, this.laid);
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
    gl.uniform1f(at("uNow"), second % 256);
    const time = this.lively ? (performance.now() / 1000) % 3600 : 0;
    gl.uniform1f(at("uTime"), time);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.laid);
    gl.uniform1i(at("uLaid"), 0);
  }

  /** Which squares hold some of it. */
  private look(
    second: number,
    seasons: Seasons,
    mud: ByHalf | null,
    light: Daylight,
  ): void {
    const { soil } = this;
    // The engine slows armies there, but a PC that can't afford it is told by
    // the words on the screen only.
    const thaws = mud !== null && seasons.frost !== null;
    if (!thaws || this.level === "least") {
      this.muddy = [];
      this.levels = "";
    } else {
      const from = seasons.snow;
      const levels = [...from, ...mud].map(Math.floor).join(" ");
      if (levels !== this.levels) {
        this.levels = levels;
        this.muddy = soil.between(from, mud);
      }
    }
    const lit = (x: number, y: number) =>
      lightAt(light, x / this.mapW, y / this.mapH);
    const squares = new Set([...this.muddy, ...soil.held.keys()]);
    const burning = soil.burning(second, SMOKES);
    // Flames go past the top of their square.
    const licked = new Set<number>();
    for (const n of burning) if (n >= soil.across) licked.add(n - soil.across);
    for (const n of licked) squares.add(n);
    const fire = 1 << Laid.Fire;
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
      this.whole = true;
      gl.deleteTexture(this.laid);
      this.laid = this.picture(width, height, cells);
      return;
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
