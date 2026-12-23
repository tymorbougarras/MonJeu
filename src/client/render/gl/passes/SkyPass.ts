/**
 * SkyPass — the weather over the map: the shade of the clouds on the land, the
 * rain and the snow that fall from them, and lightning. Weather.ts says where;
 * only what is in view is drawn, each shower in its own rectangle, so a clear
 * sky costs nothing.
 *
 * It lies under everything one plays with: borders over its shade, units,
 * tokens and names over all of it.
 */

import { withRamps } from "../effects/ramp";
import { type Aurora, auroras } from "../sky/Auroras";
import { type CalledSky, CalledWeather } from "../sky/Called";
import type { Calendar } from "../sky/Climate";
import {
  BOLT_H,
  BOLT_W,
  BOLTS,
  boltShapes,
  cloudShapes,
  framesOf,
  SHAPE_H,
  SHAPE_W,
  SHAPES,
  thicknessAt,
} from "../sky/CloudShapes";
import { type DrySpell, thinned } from "../sky/DrySpells";
import {
  type Cloud,
  type Shower,
  type SkyAt,
  type SkyInView,
  skyInView,
  type Strike,
  Weather,
} from "../sky/Weather";
import { effectPixel } from "../utils/EffectPixel";
import {
  createProgram,
  createTexture2D,
  shaderSrc,
  uniformsOf,
} from "../utils/GlUtils";
import { type Daylight, lightAt } from "../utils/SunPosition";
import type { EffectLevel } from "./EffectsPass";

import auroraFragSrc from "../shaders/sky/aurora.frag.glsl?raw";
import auroraVertSrc from "../shaders/sky/aurora.vert.glsl?raw";
import boltFragSrc from "../shaders/sky/bolt.frag.glsl?raw";
import boltVertSrc from "../shaders/sky/bolt.vert.glsl?raw";
import cloudSrc from "../shaders/sky/cloud.glsl?raw";
import cloudVertSrc from "../shaders/sky/cloud.vert.glsl?raw";
import fallFragSrc from "../shaders/sky/fall.frag.glsl?raw";
import shadeFragSrc from "../shaders/sky/shade.frag.glsl?raw";
import sieveSrc from "../shaders/sky/sieve.glsl?raw";

/** The sky is worked out this often, seconds: clouds are in no hurry. */
const EVERY = 0.2;
/** cloud.glsl's kinds. */
const KIND = { fair: 0, rain: 1, snow: 2, storm: 3 } as const;
const FLOATS = 13;
/** Bolts at once, and how long one is seen, seconds. */
const MOST_BOLTS = 6;
const BOLT_LASTS = 0.6;
/** How far its light goes, tiles. */
const BOLT_REACH = 34;
const BOLT_FLOATS = 6;
/** From this zoom on what falls is seen from near, and shows a little more. */
const NEAR = 2.5;
/** How thick a cloud is where it rains (fall.frag.glsl), and where its shade
 *  shows. */
const FALLS = 0.06;
const SHADES = 0.15;
/** How far ahead the end of a shower is looked for, and in what steps,
 *  seconds. */
const AHEAD = 150;
const STEP = 3;
/** Tiles off the screen that a flash may still light. */
const FAR_OUT = 12;
/** Half the height of an aurora, tiles, and how many there can be. */
const AURORA_TALL = 32;
const MOST_AURORAS = 6;
const AURORA_FLOATS = 5;

/** What falls, and what only passes by (small clouds, auroras), by quality. */
const SHOWN: Record<EffectLevel, { falls: boolean; passes: boolean }> = {
  full: { falls: true, passes: true },
  light: { falls: true, passes: false },
  least: { falls: false, passes: false },
};

export interface View {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface LiveBolt extends Strike {
  /** performance.now() / 1000 when it was first drawn. */
  born: number;
}

export class SkyPass {
  private readonly shade: WebGLProgram;
  private readonly fall: WebGLProgram;
  private readonly bolt: WebGLProgram;
  private readonly aurora: WebGLProgram;
  private readonly shadeAt: ReturnType<typeof uniformsOf>;
  private readonly fallAt: ReturnType<typeof uniformsOf>;
  private readonly boltAt: ReturnType<typeof uniformsOf>;
  private readonly auroraAt: ReturnType<typeof uniformsOf>;
  private readonly shapes: WebGLTexture;
  private readonly outlines: Uint8Array;
  private readonly frames: number[][];
  private readonly bolts: WebGLTexture;
  private readonly quad: WebGLBuffer;
  private readonly cloudBuf: WebGLBuffer;
  private readonly boltBuf: WebGLBuffer;
  private readonly auroraBuf: WebGLBuffer;
  private readonly cloudVao: WebGLVertexArrayObject;
  private readonly boltVao: WebGLVertexArrayObject;
  private readonly auroraVao: WebGLVertexArrayObject;
  private data = new Float32Array(128 * FLOATS);
  private readonly boltData = new Float32Array(MOST_BOLTS * BOLT_FLOATS);
  private readonly auroraData = new Float32Array(MOST_AURORAS * AURORA_FLOATS);

  private readonly weather: Weather;
  private readonly called = new CalledWeather();
  private wasCalled = false;
  /** Where the season's events keep the rain away. */
  spells: readonly DrySpell[] = [];
  private showers: Shower[] = [];
  private clouds: Cloud[] = [];
  private curtains: Aurora[] = [];
  private live: LiveBolt[] = [];
  private level: EffectLevel = "full";
  /** Of the game, when the sky was last worked out and last struck. */
  private worked = -Infinity;
  private struck = 0;
  private calendar: Calendar | null = null;
  private view: View = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  /** Whether it was drawn in the last frame asked for. */
  private shown = false;
  /** Told of each flash as it is drawn. */
  onStrike: ((strike: Strike) => void) | null = null;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly mapW: number,
    private readonly mapH: number,
  ) {
    this.weather = new Weather(mapW, mapH);
    const defines = { SHAPES, SHAPE_H, BOLT_W, BOLT_H };
    const source = (text: string) =>
      shaderSrc(
        withRamps(text)
          .replace("#include_cloud", cloudSrc)
          .replace("#include_sieve", sieveSrc),
        defines,
      );
    const vert = source(cloudVertSrc);
    this.shade = createProgram(gl, vert, source(shadeFragSrc), "SkyPass.shade");
    this.fall = createProgram(gl, vert, source(fallFragSrc), "SkyPass.fall");
    this.bolt = createProgram(
      gl,
      source(boltVertSrc),
      source(boltFragSrc),
      "SkyPass.bolt",
    );
    this.aurora = createProgram(
      gl,
      source(auroraVertSrc),
      source(auroraFragSrc),
      "SkyPass.aurora",
    );
    this.auroraAt = uniformsOf(gl, this.aurora);
    this.shadeAt = uniformsOf(gl, this.shade);
    this.fallAt = uniformsOf(gl, this.fall);
    this.boltAt = uniformsOf(gl, this.bolt);
    const picture = (
      width: number,
      height: number,
      data: Uint8Array,
      filter: number,
    ) =>
      createTexture2D(gl, {
        width,
        height,
        internalFormat: gl.R8,
        format: gl.RED,
        type: gl.UNSIGNED_BYTE,
        data,
        filter,
      });
    const outlines = cloudShapes();
    this.outlines = outlines;
    this.frames = framesOf(outlines);
    this.shapes = picture(SHAPE_W, SHAPE_H * SHAPES, outlines, gl.LINEAR);
    this.bolts = picture(BOLT_W * BOLTS, BOLT_H, boltShapes(), gl.NEAREST);

    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    this.cloudBuf = gl.createBuffer()!;
    this.cloudVao = this.instances(this.cloudBuf, [4, 4, 1, 4]);
    this.boltBuf = gl.createBuffer()!;
    this.boltVao = this.instances(this.boltBuf, [4, 2]);
    this.auroraBuf = gl.createBuffer()!;
    this.auroraVao = this.instances(this.auroraBuf, [4, 1]);
  }

  /** A quad with one buffer of instances: attributes of so many floats. */
  private instances(
    buffer: WebGLBuffer,
    sizes: readonly number[],
  ): WebGLVertexArrayObject {
    const { gl } = this;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const stride = sizes.reduce((a, b) => a + b, 0) * 4;
    let offset = 0;
    sizes.forEach((size, i) => {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, size, gl.FLOAT, false, stride, offset);
      gl.vertexAttribDivisor(1 + i, 1);
      offset += size * 4;
    });
    gl.bindVertexArray(null);
    return vao;
  }

  /** That weather passes over this place, whatever the season (tiles). */
  call(kind: CalledSky, x: number, y: number): void {
    this.called.call(kind, x, y, performance.now() / 1000);
  }

  setLevel(level: EffectLevel): void {
    this.level = level;
    this.worked = -Infinity;
  }

  /**
   * Works the sky out for this frame. `second`: of the game. Call it before
   * drawShade() and drawFall(), or hide() when neither is to come.
   */
  prepare(
    view: View,
    second: number,
    calendar: Calendar,
    light: Daylight,
  ): void {
    this.view = view;
    this.calendar = calendar;
    const { falls, passes } = SHOWN[this.level];
    const now = performance.now() / 1000;
    const called = this.called.any(now);
    this.shown = falls || called;
    if (!this.shown) return;
    const late = second - this.worked;
    if (late < 0 || late >= EVERY || called !== this.wasCalled || called) {
      this.worked = second;
      this.wasCalled = called;
      this.showers = falls ? this.showersAt(second, calendar) : [];
      this.clouds = passes ? this.weather.clouds(second) : [];
      this.curtains = passes
        ? auroras(second, calendar, light, this.mapW, this.mapH)
        : [];
      if (called) {
        this.showers.push(...this.called.showers(now));
        this.curtains.unshift(...this.called.auroras(now));
        this.curtains.splice(MOST_AURORAS);
      }
      this.upload(light);
    }
    // After a pause or a leap in time, the flashes missed are let go.
    const from = Math.max(this.struck, second - 1);
    this.struck = second;
    if (from < second) this.strike(from, second);
  }

  private showersAt(second: number, calendar: Calendar): Shower[] {
    return thinned(this.weather.at(second, calendar), this.spells, second);
  }

  hide(): void {
    this.shown = false;
    this.live = [];
  }

  private sees({ x, y }: { x: number; y: number }, w: number, h: number) {
    const v = this.view;
    return x + w > v.minX && x - w < v.maxX && y + h > v.minY && y - h < v.maxY;
  }

  private strike(from: number, to: number): void {
    const near = this.showers.filter((s) => this.sees(s, s.wide, s.tall));
    for (const strike of this.weather.strikes(near, from, to)) {
      this.flash(strike);
    }
  }

  /** One flash, of its own storms or of the season's (StormsPass). */
  flash(strike: Strike): void {
    if (!this.shown || this.live.length >= MOST_BOLTS) return;
    if (!this.sees(strike, FAR_OUT, FAR_OUT)) return;
    this.live.push({ ...strike, born: performance.now() / 1000 });
    this.onStrike?.(strike);
  }

  private upload(light: Daylight): void {
    const { gl, mapW, mapH } = this;
    const all = this.showers.length + this.clouds.length;
    if (all * FLOATS > this.data.length) {
      this.data = new Float32Array(all * 2 * FLOATS);
    }
    let o = 0;
    const put = (c: Cloud, kind: number) => {
      const d = this.data;
      d[o++] = c.x;
      d[o++] = c.y;
      d[o++] = c.wide;
      d[o++] = c.tall;
      d[o++] = c.shape;
      d[o++] = c.strength;
      d[o++] = kind;
      d[o++] = c.mirrored ? 1 : 0;
      d[o++] = lightAt(light, c.x / mapW, c.y / mapH);
      for (const side of this.frames[c.shape]) d[o++] = side;
    };
    for (const s of this.showers) put(s, KIND[s.kind]);
    for (const c of this.clouds) put(c, KIND.fair);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cloudBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.data, gl.DYNAMIC_DRAW, 0, o);
    if (this.curtains.length === 0) return;
    this.curtains.forEach(({ x, y, wide, folds, strength }, i) =>
      this.auroraData.set([x, y, wide, folds, strength], i * AURORA_FLOATS),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, this.auroraBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.auroraData, gl.DYNAMIC_DRAW);
  }

  /** The shade on the land, under the borders. `zoom`: screen pixels a tile. */
  drawShade(camera: Float32Array, zoom: number): void {
    if (!this.shown) return;
    const inView = (c: Cloud) => this.sees(c, c.wide, c.tall);
    if (!this.showers.some(inView) && !this.clouds.some(inView)) return;
    const { gl } = this;
    this.begin(this.shade, this.shadeAt, camera, zoom);
    gl.drawArraysInstanced(
      gl.TRIANGLE_STRIP,
      0,
      4,
      this.showers.length + this.clouds.length,
    );
    gl.bindVertexArray(null);
  }

  /** What falls, and lightning. */
  drawFall(camera: Float32Array, zoom: number): void {
    if (!this.shown) return;
    const { gl } = this;
    if (this.showers.some((s) => this.sees(s, s.wide, s.tall))) {
      this.begin(this.fall, this.fallAt, camera, zoom);
      gl.uniform1f(this.fallAt("uTime"), (performance.now() / 1000) % 3600);
      gl.uniform1f(this.fallAt("uQuiet"), zoom < NEAR ? 0.8 : 1);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.showers.length);
      gl.bindVertexArray(null);
    }
    this.drawBolts(camera, zoom);
    if (this.curtains.some((a) => this.sees(a, a.wide, AURORA_TALL))) {
      this.drawAuroras(camera, zoom);
    }
  }

  private drawAuroras(camera: Float32Array, zoom: number): void {
    const { gl, auroraAt: at } = this;
    gl.useProgram(this.aurora);
    gl.uniformMatrix3fv(at("uCamera"), false, camera);
    gl.uniform1f(at("uPixel"), effectPixel(zoom));
    gl.uniform1f(at("uTall"), AURORA_TALL);
    gl.uniform1f(at("uTime"), (performance.now() / 1000) % 3600);
    gl.bindVertexArray(this.auroraVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.curtains.length);
    gl.bindVertexArray(null);
  }

  private begin(
    program: WebGLProgram,
    at: ReturnType<typeof uniformsOf>,
    camera: Float32Array,
    zoom: number,
  ): void {
    const { gl } = this;
    gl.useProgram(program);
    gl.uniformMatrix3fv(at("uCamera"), false, camera);
    gl.uniform1f(at("uPixel"), effectPixel(zoom));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shapes);
    gl.uniform1i(at("uShapes"), 0);
    gl.bindVertexArray(this.cloudVao);
  }

  private drawBolts(camera: Float32Array, zoom: number): void {
    const now = performance.now() / 1000;
    this.live = this.live.filter((b) => now - b.born < BOLT_LASTS);
    if (this.live.length === 0) return;
    const { gl, boltAt: at } = this;
    this.live.forEach((b, i) => {
      const look = [b.shape % BOLTS, (b.shape >> 3) & 1];
      this.boltData.set(
        [b.x, b.y, now - b.born, b.power, ...look],
        i * BOLT_FLOATS,
      );
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, this.boltBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.boltData, gl.DYNAMIC_DRAW);
    gl.useProgram(this.bolt);
    gl.uniformMatrix3fv(at("uCamera"), false, camera);
    gl.uniform1f(at("uPixel"), effectPixel(zoom));
    gl.uniform1f(at("uReach"), BOLT_REACH);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.bolts);
    gl.uniform1i(at("uBolts"), 0);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.boltVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.live.length);
    gl.bindVertexArray(null);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** What the sky does over a tile, as it is drawn; null when it isn't. */
  at(x: number, y: number): SkyAt | null {
    if (!this.shown || this.calendar === null) return null;
    const over = this.fallsAt(this.showers, x, y);
    const cloud =
      over !== null ||
      this.clouds.some((c) => thicknessAt(this.outlines, c, x, y) > SHADES);
    const aurora = this.curtains.some(
      (a) =>
        a.strength > 0.3 &&
        Math.abs(x - a.x) < a.wide * 0.8 &&
        Math.abs(y - a.y) < AURORA_TALL * 0.7,
    );
    if (over === null) {
      return { falls: "none", how: 0, cloud, aurora, left: null };
    }
    // Weather called up by hand (Called.ts) is not in the forecast.
    if (over.key < 0) {
      return { falls: over.kind, how: over.how, cloud, aurora, left: null };
    }
    let left = STEP;
    while (left < AHEAD) {
      const then = this.showersAt(this.worked + left, this.calendar);
      if (this.fallsAt(then, x, y) === null) break;
      left += STEP;
    }
    return { falls: over.kind, how: over.how, cloud, aurora, left };
  }

  /** The thickest of the showers over a tile. */
  private fallsAt(showers: readonly Shower[], x: number, y: number) {
    let best: { key: number; kind: Shower["kind"]; how: number } | null = null;
    for (const s of showers) {
      const how = thicknessAt(this.outlines, s, x, y);
      if (how > Math.max(FALLS, best?.how ?? 0))
        best = { key: s.key, kind: s.kind, how };
    }
    return best;
  }

  /** What falls on the screen now, for the ear; null when nothing is drawn. */
  inView(): SkyInView | null {
    return this.shown ? skyInView(this.showers, this.view) : null;
  }

  dispose(): void {
    const { gl } = this;
    for (const p of [this.shade, this.fall, this.bolt, this.aurora]) {
      gl.deleteProgram(p);
    }
    for (const t of [this.shapes, this.bolts]) gl.deleteTexture(t);
    for (const b of [this.quad, this.cloudBuf, this.boltBuf, this.auroraBuf]) {
      gl.deleteBuffer(b);
    }
    gl.deleteVertexArray(this.cloudVao);
    gl.deleteVertexArray(this.boltVao);
    gl.deleteVertexArray(this.auroraVao);
  }
}
