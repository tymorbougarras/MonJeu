/**
 * SeaPass — what lives and lies in the seas, the lakes and the rivers, from
 * its plan (sea/SeaPlan.ts): reefs, meadows, fish, whales, nets, wrecks. One
 * draw call over the painted sea, under everything players own; the vertex
 * shader moves it all. Nothing is planned, sent or drawn out of view, nor at
 * all from so far away that a fish is less than a pixel.
 */

import { assetUrl } from "@sovnation/shared/AssetUrls";
import { unitsOfType } from "../../frame/UnitStates";
import { type DeadUnitFx, type UnitState, UT_PORT } from "../../types";
import { PX } from "../places/PlaceAtlas";
import type { Bounds } from "../places/PlaceMap";
import { seaAt, type SeaSeen } from "../sea/SeaAt";
import {
  SEA_MATERIALS,
  SEA_PICTURES,
  seaPaints,
  type SeaPicture,
} from "../sea/SeaAtlas";
import { REALMS } from "../sea/SeaColors";
import { SEA_FROM_ZOOM, SeaPlan } from "../sea/SeaPlan";
import { LEAP, SEA_CELL, type SeaThing, Way } from "../sea/SeaThing";
import { SeaWar } from "../sea/SeaWar";
import {
  createProgram,
  createTexture2D,
  shaderSrc,
  uniformsOf,
} from "../utils/GlUtils";
import {
  NO_SEASONS,
  type Seasons,
  setSeasons,
  withSeasons,
} from "../utils/Season";
import type { EffectLevel } from "./EffectsPass";

import seaFragSrc from "../shaders/sea/sea.frag.glsl?raw";
import seaVertSrc from "../shaders/sea/sea.vert.glsl?raw";

const FLOATS = 16;
/** While squares are being worked out, what is in view is sent this often, s. */
const RESEND = 0.25;
/** Milliseconds of planning a frame. */
const BUDGET = 1.2;
/** What is a little too far to be seen is sent already. */
const AHEAD = 1.2;

/** Ships come and go in front of a port: nothing lies there, so far out and so
 *  wide, tiles. */
const FAIRWAY = { long: 20, wide: 4.5 };
/** New ports are looked for this often, seconds. */
const PORTS_EVERY = 3;
/** The seas look at the calendar this many times a year. */
const DATES = 50;

/** Pictures that do not hang by their middle: how far down the water is, and
 *  how far ahead of the beast's middle they belong, tiles. */
const HOLDS: Readonly<Record<string, readonly [number, number]>> = {
  spout: [18, 1.3],
  fluke: [13, -1.6],
};

/** What is drawn by the map's quality: how much nearer than at full quality
 *  one has to be, and how dark a shadow is. */
const QUALITY: Record<EffectLevel, { nearer: number; shade: number }> = {
  full: { nearer: 1, shade: 0.3 },
  light: { nearer: 1.5, shade: 0 },
  least: { nearer: Infinity, shade: 0 },
};

/** What may stay when nothing moves. */
const STILL: ReadonlySet<Way> = new Set([
  Way.Still,
  Way.Aged,
  Way.OnIce,
  Way.Sinks,
  Way.Spreads,
]);

export class SeaPass {
  readonly plan: SeaPlan;
  readonly war: SeaWar;
  readonly ready: Promise<void>;
  private readonly program: WebGLProgram;
  private readonly uniform: (name: string) => WebGLUniformLocation | null;
  private readonly vao: WebGLVertexArrayObject;
  private readonly quad: WebGLBuffer;
  private readonly buf: WebGLBuffer;
  private readonly atlas: WebGLTexture;
  private readonly table: WebGLTexture;
  private readonly paints: WebGLTexture;
  private atlasReady = false;
  private count = 0;
  private data = new Float32Array(512 * FLOATS);
  private quality = QUALITY.full;
  private calm = false;
  private seasons = NO_SEASONS;
  /** The way out of each port: from where, and to which side. */
  private fairways: readonly Fairway[] = [];
  /** Those in view. */
  private waysHere: readonly Fairway[] = [];
  private ports = "";
  private portsAt = -Infinity;
  /** Those that came since, not looked at yet. */
  private structures: ReadonlyMap<number, UnitState> | null = null;
  /** What the buffer holds: which squares, seen from how near. */
  private seen = "";
  private whole = false;
  private sentAt = -1;
  /** Only the Earth has seas with a life of their own. */
  private earth = false;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly mapW: number,
    private readonly mapH: number,
    terrainAt: (x: number, y: number) => number,
    /** Seconds of the game: nothing moves while it is paused. */
    private readonly now: () => number,
    /** The same bytes as a texture. */
    private readonly terrain: WebGLTexture,
  ) {
    this.plan = new SeaPlan(mapW, mapH, terrainAt);
    this.war = new SeaWar(this.plan.waters, mapW);
    const defines = {
      PX,
      LEAP,
      WAY_STILL: Way.Still,
      WAY_LEAPS: Way.Leaps,
      WAY_DIVES: Way.Dives,
      WAY_MARKS: Way.Marks,
      WAY_FOLLOWS: Way.Follows,
      WAY_FLIES: Way.Flies,
      WAY_AGED: Way.Aged,
      WAY_SPREADS: Way.Spreads,
      WAY_ONICE: Way.OnIce,
      WAY_SINKS: Way.Sinks,
      ...Object.fromEntries(
        SEA_MATERIALS.map((name, i) => [`M_${name.toUpperCase()}`, i]),
      ),
    };
    this.program = createProgram(
      gl,
      shaderSrc(withSeasons(seaVertSrc), defines),
      shaderSrc(seaFragSrc, defines),
      "SeaPass",
    );
    this.uniform = uniformsOf(gl, this.program);

    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, FLOATS * 4, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);

    const table = new Float32Array(SEA_PICTURES.length * 12);
    for (const p of SEA_PICTURES) table.set(rowOf(p), p.index * 12);
    this.table = createTexture2D(gl, {
      width: 3,
      height: SEA_PICTURES.length,
      internalFormat: gl.RGBA32F,
      format: gl.RGBA,
      type: gl.FLOAT,
      data: table,
    });
    this.paints = createTexture2D(gl, {
      width: SEA_MATERIALS.length,
      height: REALMS.length,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      data: seaPaints(REALMS.length),
    });
    this.atlas = createTexture2D(gl, {
      width: 1,
      height: 1,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      data: new Uint8Array(4),
    });
    this.ready = this.loadAtlas();
  }

  private async loadAtlas(): Promise<void> {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = assetUrl("atlases/sea-atlas.png");
    await img.decode();
    const gl = this.gl;
    // Numbers, not colours: nobody may touch them on the way.
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.pixelStorei(
      gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,
      gl.BROWSER_DEFAULT_WEBGL,
    );
    this.atlasReady = true;
  }

  /** The picture of the Earth's sea floor, or null on another world. */
  setEarth(sea: ImageBitmap | null): void {
    this.earth = sea !== null;
    this.seen = "";
    if (sea === null) return;
    // Half a tile a pixel is far more than it takes.
    const w = Math.min(sea.width, 1030);
    const h = Math.round((w * sea.height) / sea.width);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext("2d", { willReadFrequently: true });
    if (c === null) return;
    c.drawImage(sea, 0, 0, w, h);
    const rgba = c.getImageData(0, 0, w, h).data;
    const lum = new Uint8Array(w * h);
    for (let i = 0; i < lum.length; i++) {
      lum[i] =
        rgba[i * 4] * 0.3 + rgba[i * 4 + 1] * 0.5 + rgba[i * 4 + 2] * 0.2;
    }
    this.plan.setFloor(lum, w, h);
  }

  /** `calm`: nothing may move, for who asked their system for that. */
  setLevel(level: EffectLevel, calm = false): void {
    if (this.quality === QUALITY[level] && this.calm === calm) return;
    this.quality = QUALITY[level];
    this.calm = calm;
    this.seen = "";
  }

  setSeasons(seasons: Seasons): void {
    this.seasons = seasons;
  }

  /** The buildings of the game, looked at only while the seas are drawn. */
  updateStructures(units: ReadonlyMap<number, UnitState>): void {
    this.structures = units;
  }

  /** Those that are ports keep their waters clear. */
  private openPorts(now: number): void {
    const units = this.structures;
    if (units === null || now < this.portsAt + PORTS_EVERY) return;
    this.structures = null;
    this.portsAt = now;
    const at: number[] = [];
    for (const u of unitsOfType(units, UT_PORT)) if (u.isActive) at.push(u.pos);
    const ports = at.sort((a, b) => a - b).join();
    if (ports === this.ports) return;
    this.ports = ports;
    this.fairways = at.map((pos) => {
      const x = (pos % this.mapW) + 0.5;
      const y = Math.floor(pos / this.mapW) + 0.5;
      const way = this.plan.waters.seaward(x, y, 7);
      return { x, y, dx: Math.cos(way), dy: Math.sin(way) };
    });
    this.seen = "";
  }

  /** What was lost this tick: bombs and ships leave their mark. */
  applyDeadUnits(dead: readonly DeadUnitFx[]): void {
    if (this.earth) this.war.deaths(dead, this.now());
  }

  private lookAround({ minX, minY, maxX, maxY }: Bounds): void {
    const by = FAIRWAY.long + SEA_CELL * 2;
    this.waysHere = this.fairways.filter(
      ({ x, y }) =>
        x > minX - by && x < maxX + by && y > minY - by && y < maxY + by,
    );
  }

  /** Whether ships need that place. */
  private inFairway({ x, y, rx, picture, way }: SeaThing): boolean {
    // Birds are above all that, and oil goes where it wants.
    if (way === Way.Flies || way === Way.Spreads) return false;
    const reach = FAIRWAY.wide + Math.max(rx, picture.w / PX / 2) * 0.7;
    return this.waysHere.some((f) => {
      const [u, v] = [x - f.x, y - f.y];
      const along = Math.max(0, Math.min(FAIRWAY.long, u * f.dx + v * f.dy));
      return Math.hypot(u - f.dx * along, v - f.dy * along) < reach;
    });
  }

  /** Whether there may be anything to see from there. */
  private near(zoom: number): boolean {
    return (
      this.earth &&
      this.atlasReady &&
      zoom >= SEA_FROM_ZOOM * this.quality.nearer
    );
  }

  /** Works out and sends what is in view; `zoom` in screen pixels a tile. */
  prepare(view: Bounds, zoom: number): void {
    if (!this.near(zoom)) return;
    const squares = this.squaresIn(view);
    const step = Math.ceil(Math.log(zoom) / Math.log(AHEAD));
    const date = Math.floor(this.seasons.year * DATES) / DATES;
    const time = this.now();
    const now = performance.now() / 1000;
    this.openPorts(now);
    const war = this.war.state(view, time);
    const seen = `${squares.join()},${step},${date},${war}`;
    if (seen === this.seen && this.whole) return;
    const whole = this.planned(squares);
    if (seen === this.seen && !whole && now < this.sentAt + RESEND) return;
    this.seen = seen;
    this.whole = whole;
    this.sentAt = now;
    this.lookAround(view);
    this.send(this.gather(squares, AHEAD ** step, time), time);
  }

  /** From the first column and row to the last, one more all around. */
  private squaresIn({ minX, minY, maxX, maxY }: Bounds): Squares {
    const last = (size: number, max: number) =>
      Math.min(Math.ceil(size / SEA_CELL) - 1, Math.floor(max / SEA_CELL) + 1);
    return [
      Math.max(0, Math.floor(minX / SEA_CELL) - 1),
      Math.max(0, Math.floor(minY / SEA_CELL) - 1),
      last(this.mapW, maxX),
      last(this.mapH, maxY),
    ];
  }

  /** Works out some of those that are not yet, a few each frame; whether all
   *  of them are. */
  private planned([x0, y0, x1, y1]: Squares): boolean {
    const until = performance.now() + BUDGET;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        if (this.plan.known(cx, cy) !== undefined) continue;
        if (performance.now() > until) return false;
        this.plan.at(cx, cy);
      }
    }
    return true;
  }

  private gather(
    [x0, y0, x1, y1]: Squares,
    zoom: number,
    time: number,
  ): SeaThing[] {
    const things: SeaThing[] = [];
    const add = (t: SeaThing) => {
      if (this.shows(t, zoom)) things.push(t);
    };
    // Wrecks lie under all that lives, oil and planks float over it.
    const left = this.war.things(time);
    left.filter((t) => t.way === Way.Sinks).forEach(add);
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        this.plan.known(cx, cy)?.things.forEach(add);
      }
    }
    left.filter((t) => t.way !== Way.Sinks).forEach(add);
    return things;
  }

  private send(things: readonly SeaThing[], time: number): void {
    const { gl } = this;
    if (this.data.length < things.length * FLOATS) {
      this.data = new Float32Array(things.length * 2 * FLOATS);
    }
    const { data } = this;
    let i = 0;
    for (const t of things) {
      const harm = this.war.harm(t, time);
      if (harm === null) continue;
      data[i++] = t.x;
      data[i++] = t.y;
      data[i++] = t.picture.index + 512 * t.realm;
      data[i++] = t.near * this.quality.nearer;
      data[i++] = t.rx;
      data[i++] = t.ry;
      data[i++] = t.pace;
      data[i++] = t.phase;
      data[i++] = t.side;
      data[i++] = t.luck;
      data[i++] = t.every;
      data[i++] = t.start;
      data[i++] = t.way;
      data[i++] = harm.hurt;
      data[i++] = harm.fled;
      data[i++] = harm.turn;
    }
    this.count = i / FLOATS;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, i), gl.DYNAMIC_DRAW);
  }

  /** What is drawn at that point of the water, or null. */
  at(x: number, y: number, zoom: number): SeaSeen | null {
    if (!this.near(zoom)) return null;
    const now = this.now();
    const { war } = this;
    // The nearest squares are enough: nothing goes farther from its home.
    const [cx, cy] = [Math.floor(x / SEA_CELL), Math.floor(y / SEA_CELL)];
    const things: SeaThing[] = [];
    for (let j = cy - 1; j <= cy + 1; j++) {
      for (let i = cx - 1; i <= cx + 1; i++) {
        things.push(...(this.plan.known(i, j)?.things ?? []));
      }
    }
    const here = { minX: x, minY: y, maxX: x, maxY: y };
    if (war.state(here, now) !== "") things.push(...war.things(now));
    const seen = things.filter((t) => this.shows(t, zoom));
    return seaAt(seen, (t) => war.harm(t, now), x, y, now);
  }

  /** Whether it is drawn, seen from there. */
  private shows(t: SeaThing, zoom: number): boolean {
    if (t.near * this.quality.nearer > zoom) return false;
    if (this.calm && !STILL.has(t.way)) return false;
    const { year } = this.seasons;
    if (t.when && (year < t.when[0] || year > t.when[1])) return false;
    return !this.inFairway(t);
  }

  /** `zoom`: screen pixels a tile; `dpr`: pixels of the canvas to one. */
  draw(camera: Float32Array, zoom: number, dpr: number): void {
    if (this.count === 0 || !this.near(zoom)) return;
    const { gl, uniform } = this;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(uniform("uCamera"), false, camera);
    const now = this.now();
    gl.uniform1f(uniform("uNow"), this.calm ? 0 : now);
    gl.uniform1f(uniform("uClock"), now);
    gl.uniform1f(uniform("uZoom"), zoom);
    gl.uniform2f(uniform("uMapSize"), this.mapW, this.mapH);
    gl.uniform1f(uniform("uGrain"), PX / (zoom * dpr));
    gl.uniform1f(uniform("uShade"), this.quality.shade);
    [this.atlas, this.paints, this.table, this.terrain].forEach((tex, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
    });
    gl.uniform1i(uniform("uAtlas"), 0);
    gl.uniform1i(uniform("uPaints"), 1);
    gl.uniform1i(uniform("uTable"), 2);
    gl.uniform1i(uniform("uTerrain"), 3);
    setSeasons(gl, uniform, this.seasons, 4, this.atlas);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.count);
    gl.bindVertexArray(null);
  }

  /** For the lab: how much there is. */
  stats(): { count: number; whole: boolean } {
    return { count: this.count, whole: this.whole };
  }

  dispose(): void {
    const { gl } = this;
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.quad);
    gl.deleteBuffer(this.buf);
    for (const t of [this.atlas, this.table, this.paints]) gl.deleteTexture(t);
  }
}

type Squares = readonly [number, number, number, number];

interface Fairway {
  x: number;
  y: number;
  dx: number;
  dy: number;
}

/** Three texels: x y w h, frames rate turns, shadow anchor ahead. */
function rowOf(p: SeaPicture): number[] {
  const [down, ahead] = HOLDS[p.name] ?? [Math.floor(p.h / 2), 0];
  return [
    ...[p.x, p.y, p.w, p.h],
    ...[p.frames, p.rate, p.turns, 0],
    ...[p.shadow[0], p.shadow[1], down, ahead],
  ];
}
