/**
 * BeastsPass — the animals of the open land (places/Beasts.ts), one draw call
 * for all those in view. What they do is played by the shader from the time:
 * nothing is sent again before one of them begins something else.
 */

import { assetUrl } from "@sovnation/shared/AssetUrls";
import atlas from "resources/atlases/beast-atlas.json";
import type { Stretch } from "../effects/FrontLines";
import {
  type Beast,
  Beasts,
  type Bounds,
  EIGHTHS,
  FADES,
  FALLS,
  type Herd,
  type Sighting,
  stepOf,
} from "../places/Beasts";
import { SPECIES } from "../places/Fauna";
import { PX } from "../places/PlaceAtlas";
import type { Claims, Land } from "../places/Plan";
import type { Laid } from "../seasons/Soil";
import type { Scar } from "../traces/WarScars";
import {
  createProgram,
  createTexture2D,
  GLContextLostError,
  shaderSrc,
  uniformsOf,
} from "../utils/GlUtils";
import { type Daylight, lightAt } from "../utils/SunPosition";
import { type Blast, BlastKind } from "./BlastPass";
import type { EffectLevel } from "./EffectsPass";

import fragSrc from "../shaders/beasts/beasts.frag.glsl?raw";
import vertSrc from "../shaders/beasts/beasts.vert.glsl?raw";

/** Nothing of them below this zoom. */
export const BEASTS_FROM_ZOOM = 3.7;
/** How much nearer one has to be to see them, by the map's quality. */
const NEARER: Record<EffectLevel, number> = {
  full: 1,
  light: 1.4,
  least: Infinity,
};
/** Tiles round the view where they live on too. */
const BESIDE = 10;
/** Milliseconds a frame for those who look for a place. */
const BUDGET = 1;
const FLOATS = 16;
/** Pixels it runs from one picture to the next. */
const STRIDE = 3.5;
/** Seconds between two looks at the fronts; one counts from this heat on, and
 *  until nothing has moved for so many ticks. Ground worn less than that has
 *  grown over. */
const WAR_EVERY = 0.5;
const HOT = 0.03;
const COLD = 60;
const WORN = 0.25;
/** Later than any game. */
const NEVER = 1e7;

/** How much of a blast's size kills, by what it is; the others only frighten
 *  (Omen) or are no blasts at all. */
const KILLS: Partial<Record<BlastKind, number>> = {
  [BlastKind.Ground]: 1,
  [BlastKind.Dome]: 1,
  [BlastKind.Burst]: 0.9,
  [BlastKind.Lance]: 1,
  [BlastKind.Molten]: 1,
  [BlastKind.Earth]: 1,
  [BlastKind.Omen]: 0,
};

const DAY: Daylight = { sun: { mode: "off" }, ambient: 1, night: 0.4 };

/** Where it asks about the war. */
interface War {
  fronts(): Iterable<Stretch>;
  /** Whether there is a wood there, tiles. */
  wooded(x: number, y: number): boolean;
  torn(): Iterable<Scar>;
  /** What the season has laid there, tiles. */
  laid(x: number, y: number): Laid;
}

export class BeastsPass {
  readonly beasts: Beasts;
  private readonly start = performance.now();
  private readonly program: WebGLProgram | null = null;
  private readonly uniform: (name: string) => WebGLUniformLocation | null;
  private readonly vao: WebGLVertexArrayObject;
  private readonly quad: WebGLBuffer;
  private readonly buf: WebGLBuffer;
  private readonly table: WebGLTexture;
  private readonly coats: WebGLTexture;
  private readonly atlas: WebGLTexture;
  private atlasReady = false;
  private count = 0;
  private sent = -1;
  private sentVersion = -1;
  private zoom = 1;
  private nearer = NEARER.full;
  private light = DAY;
  private data = new Float32Array(64 * FLOATS);
  private lookedOut = -Infinity;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly mapW: number,
    private readonly mapH: number,
    land: Land,
    claims: Claims,
    private readonly war: War,
  ) {
    const light = (x: number, y: number) =>
      lightAt(this.light, x / mapW, y / mapH);
    this.beasts = new Beasts(
      { land, claims, lightAt: light, wooded: war.wooded, laid: war.laid },
      mapW,
      mapH,
    );
    this.table = createTexture2D(gl, {
      width: 2,
      height: SPECIES.length * 2,
      internalFormat: gl.RGBA32F,
      format: gl.RGBA,
      type: gl.FLOAT,
      data: new Float32Array(
        SPECIES.flatMap((s) =>
          [s.grown, s.young].flatMap(({ at, foot }) => {
            // Less than nothing: it hops.
            const step = stepOf(s) * (s.hops > 0 ? -1 : 1);
            return [...at, ...foot, step, STRIDE];
          }),
        ),
      ),
    });
    this.coats = createTexture2D(gl, {
      width: atlas.slots.length,
      height: atlas.coats.length,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      data: new Uint8Array(atlas.coats.flat(2)),
    });
    this.atlas = createTexture2D(gl, {
      width: 1,
      height: 1,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      data: new Uint8Array(4),
    });
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    const corners = new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]);
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    this.vao = gl.createVertexArray()!;
    this.buf = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    for (let i = 0; i < FLOATS / 4; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, FLOATS * 4, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);
    // A driver that refuses the shader costs the animals, never the game.
    try {
      const defines = { PX, FADES, FALLS, EIGHTHS, M_SHADOW: 1, ...framesOf() };
      this.program = createProgram(
        gl,
        shaderSrc(vertSrc, defines),
        shaderSrc(fragSrc, defines),
        "BeastsPass",
      );
      void this.loadAtlas();
    } catch (e) {
      if (e instanceof GLContextLostError) throw e;
      console.error(e);
    }
    this.uniform =
      this.program === null ? () => null : uniformsOf(gl, this.program);
  }

  private async loadAtlas(): Promise<void> {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = assetUrl("atlases/beast-atlas.png");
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

  private now(): number {
    return (performance.now() - this.start) / 1000;
  }

  /** How many of them there are (the map's quality), and whether they move. */
  setLevel(level: EffectLevel, still: boolean): void {
    this.nearer = NEARER[level];
    this.beasts.still = still;
    this.sent = -1;
  }

  /** Looks at the fronts again, and at what they have torn up by now. */
  private lookOut(now: number): void {
    if (now < this.lookedOut + WAR_EVERY) return;
    this.lookedOut = now;
    const hot = [...this.war.fronts()].filter(
      (s) => s.heat > HOT && s.still < COLD,
    );
    const torn = [...this.war.torn()].filter((s) => s.worn > WORN);
    this.beasts.war(hot, torn);
  }

  /** An explosion somewhere on the map, or the shadow of one to come. */
  struck({ kind, x, y, size, delay = 0 }: Blast): void {
    const kills = KILLS[kind];
    if (kills === undefined || !this.near(x, y, size)) return;
    this.beasts.blow(x, y, size * kills, this.now() + delay);
  }

  /** A great bomb fell there, seen or not: nobody grazes in its ashes. */
  burnt(x: number, y: number, r: number): void {
    this.beasts.burnt(x, y, r, this.now());
  }

  /** Whether anybody would see what it does. */
  private near(x: number, y: number, size: number): boolean {
    const { view } = this;
    if (view === null) return false;
    const by = size * 1.5 + 30;
    return (
      x > view.minX - by &&
      x < view.maxX + by &&
      y > view.minY - by &&
      y < view.maxY + by
    );
  }

  hide(): void {
    this.count = 0;
    this.sent = -1;
    this.view = null;
  }
  private view: Bounds | null = null;

  /** Lets those in view (tiles) live on, and sends what is new. */
  prepare(seen: Bounds, zoom: number, light: Daylight): void {
    this.zoom = zoom / this.nearer;
    if (this.zoom < BEASTS_FROM_ZOOM || !this.atlasReady) {
      this.hide();
      return;
    }
    this.light = light;
    const { beasts } = this;
    const { minX, minY, maxX, maxY } = seen;
    // Those of the next pastures may have a foot in the picture.
    const view = {
      minX: minX - BESIDE,
      minY: minY - BESIDE,
      maxX: maxX + BESIDE,
      maxY: maxY + BESIDE,
    };
    this.view = view;
    this.lookOut(this.now());
    const until = performance.now() + BUDGET;
    beasts.work(view, this.now(), until, this.zoom);
    const framing = beasts.framing(view, this.zoom);
    if (framing === this.sent && beasts.version === this.sentVersion) return;
    this.sent = framing;
    this.sentVersion = beasts.version;
    const list = beasts.shown(view, this.zoom);
    this.count = list.length;
    if (this.data.length < list.length * FLOATS) {
      this.data = new Float32Array(list.length * FLOATS * 2);
    }
    list.forEach(([herd, b], i) => this.data.set(sceneOf(herd, b), i * FLOATS));
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    const used = this.data.subarray(0, list.length * FLOATS);
    gl.bufferData(gl.ARRAY_BUFFER, used, gl.DYNAMIC_DRAW);
  }

  /** The animal drawn nearest to there, at most `within` from it, all in tiles;
   *  null where none is to be seen. */
  at(x: number, y: number, within: number): Sighting | null {
    const { view } = this;
    if (view === null || this.count === 0 || this.program === null) return null;
    return this.beasts.near(view, this.zoom, { x, y }, within, this.now());
  }

  draw(camera: Float32Array): void {
    if (this.count === 0 || this.program === null) return;
    const { gl, uniform: u, light } = this;
    const { sun, ambient, night } = light;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(u("uCamera"), false, camera);
    gl.uniform1f(u("uNow"), this.now());
    gl.uniform1f(u("uZoom"), this.zoom);
    gl.uniform1i(u("uStill"), this.beasts.still ? 1 : 0);
    gl.uniform2f(u("uMapSize"), this.mapW, this.mapH);
    gl.uniform1i(u("uSunMode"), sun.mode === "sun" ? 1 : 0);
    if (sun.mode === "sun") {
      gl.uniform2f(u("uSun"), sun.longitude, sun.declination);
    }
    gl.uniform1f(u("uAmbient"), ambient);
    gl.uniform1f(u("uNightAmbient"), night);
    const textures: [string, WebGLTexture][] = [
      ["uTable", this.table],
      ["uAtlas", this.atlas],
      ["uCoats", this.coats],
    ];
    textures.forEach(([name, tex], i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(u(name), i);
    });
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.count);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.quad);
    gl.deleteBuffer(this.buf);
    for (const t of [this.table, this.atlas, this.coats]) gl.deleteTexture(t);
  }
}

/** AT_WALK and the like: where the pictures of each pose begin. */
function framesOf(): Record<string, number> {
  const at: Record<string, number> = {};
  let n = 0;
  for (const [pose, frames] of atlas.poses as [string, number][]) {
    at[`AT_${pose.toUpperCase()}`] = n;
    n += frames;
  }
  return at;
}

/** What beasts.vert.glsl unpacks. */
function sceneOf({ least }: Herd, b: Beast): number[] {
  const until = Math.min(b.until, NEVER);
  return [
    ...[b.fromX, b.fromY, b.toX, b.toY],
    ...[b.start, b.pace, b.begin, until],
    b.species.row + (b.young ? 1 : 0),
    b.act + (b.runs ? 8 : 0) + (b.left ? 16 : 0) + 32 * EIGHTHS * b.turns,
    b.coat,
    b.seed + 256 * Math.round(least * 10),
    ...[b.rx, b.ry, b.born, b.gone],
  ];
}
