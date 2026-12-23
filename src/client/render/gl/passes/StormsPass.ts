/**
 * StormsPass — hurricanes, storms at sea, sandstorms, cold waves and the smoke
 * of forest fires (storms/Storms.ts), each in one rectangle that travels with it. Over all
 * that stands, under all that moves and all that is read: nothing one plays
 * with is hidden by the weather. No storm, no cost.
 */

import { withRamps } from "../effects/ramp";
import type { Strike } from "../sky/Weather";
import { NOISE, noisePicture } from "../storms/Noise";
import {
  flashesOf,
  FRONT,
  gone,
  placeOf,
  seedOf,
  type Storm,
  type StormKind,
  strengthOf,
  wayOf,
} from "../storms/Storms";
import { effectPixel } from "../utils/EffectPixel";
import {
  createProgram,
  createTexture2D,
  shaderSrc,
  uniformsOf,
} from "../utils/GlUtils";
import { type Daylight, lightAt } from "../utils/SunPosition";
import type { View } from "./SkyPass";

import sieveSrc from "../shaders/sky/sieve.glsl?raw";
import coldFragSrc from "../shaders/storms/cold.frag.glsl?raw";
import cycloneFragSrc from "../shaders/storms/cyclone.frag.glsl?raw";
import sandFragSrc from "../shaders/storms/sand.frag.glsl?raw";
import smokeFragSrc from "../shaders/storms/smoke.frag.glsl?raw";
import stormSrc from "../shaders/storms/storm.glsl?raw";
import stormVertSrc from "../shaders/storms/storm.vert.glsl?raw";

/** Pictures a second: what the map's own effects have. */
const BEAT = 12;
/** Seconds that lightning lights the clouds of a storm at sea: two pictures. */
const GLOWS = 2 / BEAT;

interface Look {
  frag: string;
  /** How far it is drawn from its middle, in radii. */
  reach: number;
}

const CYCLONE: Look = { frag: cycloneFragSrc, reach: 1.2 };
const LOOKS: Readonly<Record<StormKind, Look>> = {
  hurricane: CYCLONE,
  sea: CYCLONE,
  sand: { frag: sandFragSrc, reach: 1.25 },
  cold: { frag: coldFragSrc, reach: 1.2 },
  smoke: { frag: smokeFragSrc, reach: 1.15 },
};

interface Program {
  program: WebGLProgram;
  at: ReturnType<typeof uniformsOf>;
  /** The storm it drew last, whose own settings it still has. */
  last: Storm | null;
}

export class StormsPass {
  private readonly programs = new Map<Look, Program>();
  private readonly noise: WebGLTexture;
  private readonly quad: WebGLBuffer;
  private readonly vao: WebGLVertexArrayObject;
  private storms: Storm[] = [];
  private lively = true;
  private struck = 0;
  /** The lightning in the clouds of each storm at sea, and the picture it was
   *  looked for: there are twelve a second. */
  private readonly glows = new Map<number, Strike>();
  private glowed = -1;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly mapW: number,
    private readonly mapH: number,
    /** The engine's bytes, a texel to a tile (R8UI). */
    private readonly terrain: WebGLTexture,
  ) {
    const source = (text: string) =>
      shaderSrc(
        withRamps(text.replace("#include_storm", stormSrc)).replace(
          "#include_sieve",
          sieveSrc,
        ),
        { NOISE, FRONT },
      );
    const vert = source(stormVertSrc);
    for (const look of new Set(Object.values(LOOKS))) {
      const program = createProgram(gl, vert, source(look.frag), "StormsPass");
      const at = uniformsOf(gl, program);
      gl.useProgram(program);
      gl.uniform1i(at("uNoise"), 0);
      gl.uniform1i(at("uTerrain"), 1);
      this.programs.set(look, { program, at, last: null });
    }
    this.noise = createTexture2D(gl, {
      width: NOISE,
      height: NOISE,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      data: noisePicture(),
      filter: gl.LINEAR,
      wrap: gl.REPEAT,
    });
    this.quad = gl.createBuffer()!;
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  /** All that are about, the announced ones included. */
  set(storms: readonly Storm[]): void {
    this.storms = [...storms];
  }

  /** Whether they may turn, blow and flash. They travel all the same, and are
   *  drawn at the lowest quality too: they catch ships and armies. */
  setLively(lively: boolean): void {
    this.lively = lively;
  }

  /** The lightning since last asked. `second`: of the game. */
  flashes(second: number): Strike[] {
    // After a pause or a leap in time, the flashes missed are let go.
    const from = Math.max(this.struck, second - 1);
    this.struck = second;
    if (!this.lively || from >= second) return [];
    return this.storms.flatMap((s) => flashesOf(s, from, second));
  }

  /** `zoom`: screen pixels a tile. */
  draw(
    camera: Float32Array,
    zoom: number,
    view: View,
    second: number,
    light: Daylight,
  ): void {
    if (this.storms.length === 0) return;
    this.storms = this.storms.filter((s) => !gone(s, second));
    const { gl, mapW, mapH } = this;
    const pixel = effectPixel(zoom);
    this.findGlows(second);
    for (const s of this.storms) {
      const strength = strengthOf(s, second);
      if (strength <= 0) continue;
      const { x, y } = placeOf(s, second);
      const look = LOOKS[s.kind];
      const reach = Math.ceil((s.radius * look.reach) / pixel) * pixel;
      if (
        x + reach < view.minX ||
        x - reach > view.maxX ||
        y + reach < view.minY ||
        y - reach > view.maxY
      ) {
        continue;
      }
      const known = this.programs.get(look)!;
      const { program, at } = known;
      gl.useProgram(program);
      if (known.last !== s) {
        known.last = s;
        gl.uniform1f(at("uRadius"), s.radius);
        gl.uniform2fv(at("uWay"), wayOf(s));
        gl.uniform1f(at("uSeed"), seedOf(s));
        gl.uniform1f(at("uTurn"), s.turn);
        gl.uniform1f(at("uEye"), s.kind === "hurricane" ? 1 : 0);
      }
      gl.uniformMatrix3fv(at("uCamera"), false, camera);
      gl.uniform1f(at("uPixel"), pixel);
      // It moves by whole pixels, and its own pixels with it.
      gl.uniform2f(
        at("uMiddle"),
        Math.round(x / pixel) * pixel,
        Math.round(y / pixel) * pixel,
      );
      gl.uniform1f(at("uReach"), reach);
      gl.uniform1f(at("uStrength"), strength);
      const time = this.lively ? (performance.now() / 1000) % 3600 : 100;
      gl.uniform1f(at("uTime"), Math.floor(time * BEAT) / BEAT);
      gl.uniform1f(at("uDay"), lightAt(light, x / mapW, y / mapH));
      if (look === CYCLONE) {
        const flash = this.glows.get(s.id);
        gl.uniform3f(
          at("uFlash"),
          flash ? flash.x - x : 0,
          flash ? flash.y - y : 0,
          flash ? flash.power : 0,
        );
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.noise);
      if (s.kind === "smoke") {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.terrain);
        gl.activeTexture(gl.TEXTURE0);
      }
      gl.bindVertexArray(this.vao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindVertexArray(null);
    }
  }

  private findGlows(second: number): void {
    const beat = Math.floor(second * BEAT);
    if (beat === this.glowed) return;
    this.glowed = beat;
    this.glows.clear();
    if (!this.lively) return;
    for (const s of this.storms) {
      if (s.kind !== "sea") continue;
      const [flash] = flashesOf(s, second - GLOWS, second);
      if (flash !== undefined) this.glows.set(s.id, flash);
    }
  }

  dispose(): void {
    const { gl } = this;
    for (const { program } of this.programs.values()) gl.deleteProgram(program);
    gl.deleteTexture(this.noise);
    gl.deleteBuffer(this.quad);
    gl.deleteVertexArray(this.vao);
  }
}
