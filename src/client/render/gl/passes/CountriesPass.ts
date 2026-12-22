/**
 * CountriesPass — what one sees of how a country is doing: its lights by
 * night (Fortunes.ts, read by PointLightPass and PlacesPass) and, in the rich
 * ones, cranes beside the great cities (BuildingSites.ts).
 */

import { unitsOfType } from "../../frame/UnitStates";
import { type UnitState, UT_CITY } from "../../types";
import { BuildingSites, type City } from "../countries/BuildingSites";
import { CRANE, cranePixels } from "../countries/crane";
import { type Country, Fortunes } from "../countries/Fortunes";
import { PX } from "../places/PlaceAtlas";
import type { Scar } from "../traces/WarScars";
import { getPaletteSize } from "../utils/ColorUtils";
import {
  createProgram,
  createTexture2D,
  shaderSrc,
  uniformsOf,
} from "../utils/GlUtils";
import { type Daylight, lightAt } from "../utils/SunPosition";
import type { EffectLevel } from "./EffectsPass";

import craneFragSrc from "../shaders/countries/crane.frag.glsl?raw";
import craneVertSrc from "../shaders/countries/crane.vert.glsl?raw";

const FLOATS = 5;
/** Ticks between two looks at the cities, and of the game a second. */
const EVERY = 50;
const TICKS_A_SECOND = 10;
/** The cranes come with the houses, pixels a tile. */
const FROM_ZOOM = 2.6;
const CLEAR_ZOOM = 3;

export class CountriesPass {
  private readonly fortunes: Fortunes;
  private readonly sites: BuildingSites;
  /** Fortunes.lights, for the windows (PlacesPass). */
  readonly lamps: { texture: WebGLTexture; wide: number; rows: number };
  private readonly program: WebGLProgram;
  private readonly at: ReturnType<typeof uniformsOf>;
  private readonly vao: WebGLVertexArrayObject;
  private readonly quad: WebGLBuffer;
  private readonly places: WebGLBuffer;
  private readonly crane: WebGLTexture;
  private level: EffectLevel = "full";
  private last = -Infinity;
  private count = 0;
  private stale = false;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly mapW: number,
    private readonly mapH: number,
    ownerAt: (x: number, y: number) => number,
    /** Something is built in that rectangle, tiles. */
    built: (x: number, y: number, w: number, h: number) => boolean,
  ) {
    this.fortunes = new Fortunes(mapW, mapH, getPaletteSize());
    this.sites = new BuildingSites({ ownerAt, built });
    const { wide, rows, tall } = this.fortunes;
    const texture = createTexture2D(gl, {
      width: wide,
      height: tall,
      internalFormat: gl.R8,
      format: gl.RED,
      type: gl.UNSIGNED_BYTE,
      data: null,
      filter: gl.NEAREST,
    });
    this.lamps = { texture, wide, rows };
    this.crane = createTexture2D(gl, {
      width: CRANE.w * CRANE.frames,
      height: CRANE.h,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      data: cranePixels(),
      filter: gl.LINEAR,
    });
    const defines = { PX, WIDE: CRANE.w, TALL: CRANE.h, FRAMES: CRANE.frames };
    this.program = createProgram(
      gl,
      shaderSrc(craneVertSrc, defines),
      shaderSrc(craneFragSrc, defines),
      "CountriesPass",
    );
    this.at = uniformsOf(gl, this.program);
    this.quad = gl.createBuffer()!;
    this.places = gl.createBuffer()!;
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.places);
    for (const [i, size, from] of [
      [1, 4, 0],
      [2, 1, 16],
    ]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, FLOATS * 4, from);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);
    this.sendLamps();
  }

  setLevel(level: EffectLevel): void {
    this.level = level;
  }

  /** How bright `owner`'s buildings are on that tile, 1 the usual. */
  brightness(x: number, y: number, owner: number): number {
    return this.fortunes.at(x, y, owner);
  }

  /** Once a tick of the game. */
  tick(
    now: number,
    countries: Iterable<Country>,
    scars: Iterable<Scar>,
    units: ReadonlyMap<number, UnitState>,
  ): void {
    // A PC that has none to spare has no night either.
    if (this.level === "least") return;
    if (now < this.last) {
      this.last = -Infinity;
      this.sites.clear();
    }
    if (now - this.last < EVERY) return;
    this.last = now;
    this.fortunes.tick(now, countries, scars);
    if (this.fortunes.changed) this.sendLamps();
    const rich = (owner: number) => this.fortunes.rich(owner);
    this.sites.look(this.cities(units), rich, now / TICKS_A_SECOND);
    this.stale = true;
  }

  private *cities(units: ReadonlyMap<number, UnitState>): Generator<City> {
    for (const u of unitsOfType(units, UT_CITY)) {
      if (!u.isActive || u.underConstruction) continue;
      const x = u.pos % this.mapW;
      const y = (u.pos - x) / this.mapW;
      yield { id: u.id, x, y, owner: u.ownerID, level: u.level };
    }
  }

  private sendLamps(): void {
    const { gl, fortunes } = this;
    fortunes.changed = false;
    gl.bindTexture(gl.TEXTURE_2D, this.lamps.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      fortunes.wide,
      fortunes.tall,
      gl.RED,
      gl.UNSIGNED_BYTE,
      fortunes.lights,
    );
  }

  /** `zoom`: screen pixels a tile. `second`: of the game. */
  draw(
    camera: Float32Array,
    zoom: number,
    second: number,
    light: Daylight,
  ): void {
    if (this.level === "least" || zoom < FROM_ZOOM) return;
    if (this.stale) this.send(light);
    if (this.count === 0) return;
    const { gl, at } = this;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(at("uCamera"), false, camera);
    gl.uniform1f(at("uNow"), second);
    const near = (zoom - FROM_ZOOM) / (CLEAR_ZOOM - FROM_ZOOM);
    gl.uniform1f(at("uShow"), Math.min(1, near));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.crane);
    gl.uniform1i(at("uCrane"), 0);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count);
    gl.bindVertexArray(null);
  }

  private send(light: Daylight): void {
    this.stale = false;
    const all = [...this.sites.sites.values()].sort((a, b) => a.y - b.y);
    this.count = all.length;
    if (this.count === 0) return;
    const data = new Float32Array(this.count * FLOATS);
    all.forEach(({ x, y, seed, born }, i) => {
      const day = lightAt(light, x / this.mapW, y / this.mapH);
      data.set([x, y, seed, born, day], i * FLOATS);
    });
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.places);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  }

  dispose(): void {
    const { gl } = this;
    gl.deleteProgram(this.program);
    gl.deleteTexture(this.lamps.texture);
    gl.deleteTexture(this.crane);
    gl.deleteBuffer(this.quad);
    gl.deleteBuffer(this.places);
    gl.deleteVertexArray(this.vao);
  }
}
