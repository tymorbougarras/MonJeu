/**
 * ArmyTintPass — SovNation living army: each country's troops, where they
 * stand and as many as they are (ArmyTint, ArmyPlaces, the engine's
 * ArmyField), in its own hue, never black (ArmyInk). Up close every soldier
 * is seen (ArmySwarm); from afar, the body they make, painted once for each
 * tile, not for each pixel of the screen (KeptPicture).
 */

import { renderDpr, renderScale } from "../utils/Dpr";
import { createProgram, createTexture2D, shaderSrc } from "../utils/GlUtils";
import { KeptPicture, type Sight } from "../utils/KeptPicture";
import { TILE_DEFINES } from "../utils/TileCodec";
import { armyDrift } from "./ArmyDrift";
import { ArmyInk, INK } from "./ArmyInk";
import { COVER, COVER_BEND } from "./ArmyPlaces";
import { ArmySwarm, type View } from "./ArmySwarm";
import { ArmyTintState, IMPACT_MAX, Rect } from "./ArmyTint";

import bodySrc from "../shaders/army-tint/army-body.glsl?raw";
import inkSrc from "../shaders/army-tint/army-ink.glsl?raw";
import marchFragSrc from "../shaders/army-tint/army-march.frag.glsl?raw";
import marchVertSrc from "../shaders/army-tint/army-march.vert.glsl?raw";
import shadeSrc from "../shaders/army-tint/army-shade.glsl?raw";
import fragSrc from "../shaders/army-tint/army-tint.frag.glsl?raw";
import vertSrc from "../shaders/army-tint/army-tint.vert.glsl?raw";

/** The shade follows the troops and the land that often, thirty times a second. */
const STEP_MS = 33;
/** Closer than this (CSS px a tile), the army is seen as its soldiers. */
const SOLDIERS_FROM = 0.95;
/** The smallest a pixel of dust gets on screen (px). */
const BLOCK_PX = 3;
/** A landing's ring runs at least this far on screen (px). */
const RING_PX = 36;

function wholeOf(s: ArmyTintState): Rect {
  return { x0: 0, y0: 0, x1: s.cw - 1, y1: s.ch - 1 };
}

/**
 * How much darker than its country's colour a soldier is (the army at rest:
 * half at the most), the dust behind it, and the darkest of all: never black.
 */
const SOLDIER_DARK = 0.45;
const SOLDIER_DUST = 0.16;
const SOLDIER_MOST = 0.54;

/** The uniforms of army-shade.glsl, that both programs share. */
const SHADE_UNIFORMS = [
  "uTiles",
  "uField",
  "uAlpha",
  "uCell",
  "uMine",
  "uFocus",
  "uMineAlpha",
] as const;
type ShadeUniforms = Record<
  (typeof SHADE_UNIFORMS)[number],
  WebGLUniformLocation | null
>;

function shadeUniforms(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
): ShadeUniforms {
  const out = {} as ShadeUniforms;
  for (const name of SHADE_UNIFORMS) {
    out[name] = gl.getUniformLocation(program, name);
  }
  return out;
}

const withShade = (src: string) =>
  src
    .replace("//#shade", () => shadeSrc)
    .replace("//#body", () => bodySrc)
    .replace("//#ink", () => inkSrc);

export class ArmyTintPass {
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private quad: WebGLBuffer;
  private fieldTex: WebGLTexture | null = null;
  private state: ArmyTintState | null = null;
  private uploaded = -1;
  private readonly kept: KeptPicture;
  private readonly ink: ArmyInk;
  private readonly drift: WebGLTexture;
  private uInk: WebGLUniformLocation | null;
  private uDrift: WebGLUniformLocation | null;
  private uNow: WebGLUniformLocation | null;
  /** Changes when any land changes hands. */
  private lands = 0;
  private uCamera: WebGLUniformLocation | null;
  private shade: ShadeUniforms;
  private uMapSize: WebGLUniformLocation | null;
  private uBlock: WebGLUniformLocation | null;
  private uRings: WebGLUniformLocation | null;
  private uRingCount: WebGLUniformLocation | null;
  /** The soldiers of a G (ArmyMarch), over the tint. */
  private march: WebGLProgram;
  private marchVao: WebGLVertexArrayObject;
  private marchBuf: WebGLBuffer;
  private mCamera: WebGLUniformLocation | null;
  private mShade: ShadeUniforms;
  private mMan: WebGLUniformLocation | null;
  private readonly ringData = new Float32Array(IMPACT_MAX * 4);

  constructor(
    private gl: WebGL2RenderingContext,
    private tileTex: WebGLTexture,
    private mapW: number,
    private mapH: number,
    private terrainTex: WebGLTexture,
    palette: Float32Array,
  ) {
    this.ink = new ArmyInk(gl, palette);
    this.drift = armyDrift(gl);
    this.program = createProgram(
      gl,
      vertSrc,
      shaderSrc(withShade(fragSrc), {
        OWNER_MASK: TILE_DEFINES.OWNER_MASK,
        RINGS: IMPACT_MAX,
        COVER,
        COVER_BEND,
        ...INK,
      }),
      "ArmyTintPass",
    );
    this.uCamera = gl.getUniformLocation(this.program, "uCamera");
    this.uMapSize = gl.getUniformLocation(this.program, "uMapSize");
    this.shade = shadeUniforms(gl, this.program);
    this.uBlock = gl.getUniformLocation(this.program, "uBlock");
    this.uInk = gl.getUniformLocation(this.program, "uInk");
    this.uDrift = gl.getUniformLocation(this.program, "uDrift");
    this.uNow = gl.getUniformLocation(this.program, "uNow");
    this.uRings = gl.getUniformLocation(this.program, "uRings");
    this.uRingCount = gl.getUniformLocation(this.program, "uRingCount");
    this.kept = new KeptPicture(gl, mapW, mapH, "ArmyTintPass.kept", STEP_MS);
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

    this.march = createProgram(
      gl,
      marchVertSrc,
      shaderSrc(withShade(marchFragSrc), {
        OWNER_MASK: TILE_DEFINES.OWNER_MASK,
        DARK: SOLDIER_DARK,
        DUST: SOLDIER_DUST,
        MOST: SOLDIER_MOST,
      }),
      "ArmyMarch",
    );
    this.mCamera = gl.getUniformLocation(this.march, "uCamera");
    this.mMan = gl.getUniformLocation(this.march, "uMan");
    this.mShade = shadeUniforms(gl, this.march);
    this.marchVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.marchVao);
    this.marchBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.marchBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 20, 0);
    gl.vertexAttribDivisor(0, 1);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 20, 16);
    gl.vertexAttribDivisor(1, 1);

    gl.bindVertexArray(null);
  }

  /** The field to draw (kept by MapRenderer across context losses). */
  setState(state: ArmyTintState): void {
    this.state = state;
    this.uploaded = -1;
  }

  private upload(): void {
    const s = this.state;
    if (s === null || s.version === this.uploaded) return;
    const gl = this.gl;
    if (this.fieldTex === null) {
      this.fieldTex = createTexture2D(gl, {
        width: s.cw,
        height: s.ch,
        internalFormat: gl.RGBA16UI,
        format: gl.RGBA_INTEGER,
        type: gl.UNSIGNED_SHORT,
        data: s.texels(),
        filter: gl.NEAREST,
      });
      s.takeDirty();
    } else {
      const d = s.takeDirty();
      // A new state starts from scratch, whatever it last sent.
      const r = this.uploaded < 0 ? wholeOf(s) : d;
      if (r !== null) {
        gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);
        this.send(r, s.cw, gl.RGBA_INTEGER, gl.UNSIGNED_SHORT, s.texels());
      }
    }
    this.uploaded = s.version;
  }

  /** Sends the cells of `r` alone, out of a grid `cw` cells wide. */
  private send(
    r: Rect,
    cw: number,
    format: number,
    type: number,
    data: ArrayBufferView,
  ): void {
    const gl = this.gl;
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, cw);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, r.x0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, r.y0);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      r.x0,
      r.y0,
      r.x1 - r.x0 + 1,
      r.y1 - r.y0 + 1,
      format,
      type,
      data,
    );
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
  }

  /** The countries' colours changed. */
  setPalette(palette: Float32Array): void {
    this.ink.set(palette);
  }

  /** Some land changed hands since the last frame. */
  landTaken(): void {
    this.lands++;
  }

  private swarm: ArmySwarm | null = null;
  private near = false;

  /** Has the shade ready for draw(): before anything is drawn on screen. */
  keep(sight: Sight, view: View, zoom: number, nowMs: number): void {
    const s = this.ready();
    if (s === null) return;
    const css = (zoom * renderScale()) / renderDpr();
    this.near = css >= SOLDIERS_FROM && s.places !== null;
    if (this.near) {
      this.swarm ??= new ArmySwarm(
        this.gl,
        this.tileTex,
        this.terrainTex,
        this.mapW,
        this.mapH,
        s.places!,
        this.ink,
        this.drift,
      );
      this.swarm.prepare(view, css, this.lands, nowMs);
      if (this.swarm.paintsBody) return;
    }
    const rings = s.rings(nowMs, 0).length > 0;
    const key = [
      s.version,
      this.lands,
      s.mine,
      s.alpha(nowMs),
      s.mineAlpha(nowMs),
      s.focus(nowMs),
      rings ? `${nowMs} ${zoom}` : "",
    ].join();
    this.kept.prepare(sight, 1, key, (camera) =>
      this.drawShade(s, camera, zoom, nowMs),
    );
  }

  /** `kept`: for the camera of the last keep(), whose picture will do. */
  draw(
    cameraMatrix: Float32Array,
    zoom: number,
    nowMs: number,
    kept: boolean,
  ): void {
    const s = this.ready();
    if (s === null) return;
    const gl = this.gl;
    const marching = s.marching();
    const css = (zoom * renderScale()) / renderDpr();
    if (marching) s.walk(nowMs, css);
    const swarm = kept && this.near ? this.swarm : null;
    if (swarm?.paintsBody !== true) {
      if (!kept || !this.kept.draw(cameraMatrix)) {
        this.drawShade(s, cameraMatrix, zoom, nowMs);
      }
    }
    swarm?.draw(cameraMatrix, this.vao, s.mine, s.focus(nowMs));
    if (marching) this.drawMarch(cameraMatrix, nowMs);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(null);
  }

  /** The state, sent to the graphics card; null as long as there is none. */
  private ready(): ArmyTintState | null {
    const s = this.state;
    if (s === null || s.version === 0) return null;
    this.upload();
    return this.fieldTex === null ? null : s;
  }

  private drawShade(
    s: ArmyTintState,
    cameraMatrix: Float32Array,
    zoom: number,
    nowMs: number,
  ): void {
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
    gl.uniform2f(this.uMapSize, this.mapW, this.mapH);
    this.setShade(this.shade, s, nowMs);
    gl.uniform1i(this.uInk, 2);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.ink.tex);
    gl.uniform1i(this.uDrift, 3);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.drift);
    gl.uniform1f(this.uNow, s.clock(nowMs) % 36000);
    gl.uniform1f(
      this.uBlock,
      Math.max(1, Math.ceil(BLOCK_PX / Math.max(0.01, zoom))),
    );
    const rings = s.rings(nowMs, RING_PX / Math.max(0.01, zoom));
    gl.uniform1i(this.uRingCount, rings.length / 4);
    if (rings.length > 0) {
      this.ringData.set(rings);
      gl.uniform4fv(this.uRings, this.ringData);
    }
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  private setShade(u: ShadeUniforms, s: ArmyTintState, nowMs: number): void {
    const gl = this.gl;
    gl.uniform1f(u.uAlpha, s.alpha(nowMs));
    gl.uniform1f(u.uCell, s.cell);
    gl.uniform1ui(u.uMine, s.mine);
    gl.uniform1f(u.uFocus, s.focus(nowMs));
    gl.uniform1f(u.uMineAlpha, s.mineAlpha(nowMs));
    gl.uniform1i(u.uTiles, 0);
    gl.uniform1i(u.uField, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);
  }

  private drawMarch(cameraMatrix: Float32Array, nowMs: number): void {
    const s = this.state!;
    const march = s.march;
    if (march.seen === 0) return;
    const gl = this.gl;
    gl.useProgram(this.march);
    gl.uniformMatrix3fv(this.mCamera, false, cameraMatrix);
    gl.uniform1f(this.mMan, march.man);
    this.setShade(this.mShade, s, nowMs);
    gl.bindVertexArray(this.marchVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.marchBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      march.data.subarray(0, march.seen * 5),
      gl.STREAM_DRAW,
    );
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 18, march.seen);
  }

  dispose(): void {
    this.kept.dispose();
    this.swarm?.dispose();
    this.ink.dispose();
    this.gl.deleteTexture(this.drift);
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteBuffer(this.quad);
    if (this.fieldTex !== null) this.gl.deleteTexture(this.fieldTex);
    this.gl.deleteProgram(this.march);
    this.gl.deleteVertexArray(this.marchVao);
    this.gl.deleteBuffer(this.marchBuf);
  }
}
