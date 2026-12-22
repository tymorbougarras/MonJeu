/**
 * ArmyTintPass — SovNation living army: each country's troops darken its
 * own colour where they stand (see ArmyTint.ts and the engine's ArmyField).
 * One quad over the map: black at most ARMY_TINT_MAX opaque over the
 * country, i.e. its own hue at most that much darker, never black.
 */

import { renderDpr, renderScale } from "../utils/Dpr";
import { createProgram, createTexture2D, shaderSrc } from "../utils/GlUtils";
import { TILE_DEFINES } from "../utils/TileCodec";
import { FILES, PITCH, RANKS, SOLDIERS } from "./ArmyMarch";
import { ARMY_TINT_MAX, ArmyTintState, IMPACT_MAX, Rect } from "./ArmyTint";

import marchFragSrc from "../shaders/army-tint/army-march.frag.glsl?raw";
import marchVertSrc from "../shaders/army-tint/army-march.vert.glsl?raw";
import fragSrc from "../shaders/army-tint/army-tint.frag.glsl?raw";
import vertSrc from "../shaders/army-tint/army-tint.vert.glsl?raw";

/** The smallest a pixel of dust gets on screen (px). */
const BLOCK_PX = 3;
/** A landing's ring runs at least this far on screen (px). */
const RING_PX = 36;

function wholeOf(s: ArmyTintState): Rect {
  return { x0: 0, y0: 0, x1: s.cw - 1, y1: s.ch - 1 };
}

export class ArmyTintPass {
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private quad: WebGLBuffer;
  private fieldTex: WebGLTexture | null = null;
  private state: ArmyTintState | null = null;
  private uploaded = -1;
  private uCamera: WebGLUniformLocation | null;
  private uMapSize: WebGLUniformLocation | null;
  private uTiles: WebGLUniformLocation | null;
  private uField: WebGLUniformLocation | null;
  private uAlpha: WebGLUniformLocation | null;
  private uCell: WebGLUniformLocation | null;
  private uMax: WebGLUniformLocation | null;
  private uMine: WebGLUniformLocation | null;
  private uFocus: WebGLUniformLocation | null;
  private uMineAlpha: WebGLUniformLocation | null;
  private uBlock: WebGLUniformLocation | null;
  private uPool: WebGLUniformLocation | null;
  private uRings: WebGLUniformLocation | null;
  private uRingCount: WebGLUniformLocation | null;
  /** The companies of soldiers on the march (ArmyMarch), over the tint. */
  private march: WebGLProgram;
  private marchVao: WebGLVertexArrayObject;
  private marchBuf: WebGLBuffer;
  private mCamera: WebGLUniformLocation | null;
  private mMan: WebGLUniformLocation | null;
  private mManPx: WebGLUniformLocation | null;
  private mMine: WebGLUniformLocation | null;
  private mTiles: WebGLUniformLocation | null;
  private readonly ringData = new Float32Array(IMPACT_MAX * 4);

  constructor(
    private gl: WebGL2RenderingContext,
    private tileTex: WebGLTexture,
    private mapW: number,
    private mapH: number,
  ) {
    this.program = createProgram(
      gl,
      vertSrc,
      shaderSrc(fragSrc, {
        OWNER_MASK: TILE_DEFINES.OWNER_MASK,
        RINGS: IMPACT_MAX,
      }),
      "ArmyTintPass",
    );
    this.uCamera = gl.getUniformLocation(this.program, "uCamera");
    this.uMapSize = gl.getUniformLocation(this.program, "uMapSize");
    this.uTiles = gl.getUniformLocation(this.program, "uTiles");
    this.uField = gl.getUniformLocation(this.program, "uField");
    this.uAlpha = gl.getUniformLocation(this.program, "uAlpha");
    this.uCell = gl.getUniformLocation(this.program, "uCell");
    this.uMax = gl.getUniformLocation(this.program, "uMax");
    this.uPool = gl.getUniformLocation(this.program, "uPool");
    this.uMine = gl.getUniformLocation(this.program, "uMine");
    this.uFocus = gl.getUniformLocation(this.program, "uFocus");
    this.uMineAlpha = gl.getUniformLocation(this.program, "uMineAlpha");
    this.uBlock = gl.getUniformLocation(this.program, "uBlock");
    this.uRings = gl.getUniformLocation(this.program, "uRings");
    this.uRingCount = gl.getUniformLocation(this.program, "uRingCount");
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
      shaderSrc(marchVertSrc, { FILES, RANKS, PITCH }),
      shaderSrc(marchFragSrc, { OWNER_MASK: TILE_DEFINES.OWNER_MASK }),
      "ArmyMarch",
    );
    this.mCamera = gl.getUniformLocation(this.march, "uCamera");
    this.mMan = gl.getUniformLocation(this.march, "uMan");
    this.mManPx = gl.getUniformLocation(this.march, "uManPx");
    this.mMine = gl.getUniformLocation(this.march, "uMine");
    this.mTiles = gl.getUniformLocation(this.march, "uTiles");
    this.marchVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.marchVao);
    this.marchBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.marchBuf);
    for (const [at, size, from] of [
      [0, 4, 0],
      [1, 2, 16],
    ]) {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, 24, from);
      gl.vertexAttribDivisor(at, 1);
    }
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

  draw(cameraMatrix: Float32Array, zoom: number, nowMs: number): void {
    const s = this.state;
    if (s === null || s.version === 0) return;
    this.upload();
    if (this.fieldTex === null) return;
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
    gl.uniform2f(this.uMapSize, this.mapW, this.mapH);
    gl.uniform1f(this.uAlpha, s.alpha(nowMs));
    gl.uniform1f(this.uCell, s.cell);
    gl.uniform1f(this.uMax, ARMY_TINT_MAX);
    gl.uniform1ui(this.uMine, s.mine);
    gl.uniform1f(this.uFocus, s.focus(nowMs));
    gl.uniform1f(this.uMineAlpha, s.mineAlpha(nowMs));
    const marching = s.marching();
    if (marching) s.walk(nowMs, zoom, renderDpr() / renderScale());
    gl.uniform4fv(this.uPool, s.pool(nowMs));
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
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
    gl.uniform1i(this.uTiles, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);
    gl.uniform1i(this.uField, 1);
    // Black at up to uMax opacity over the country's colour: the colour
    // times (1 - a), its own hue, darker (the overlays draw into a
    // transparent target, so a multiply blend would have nothing to scale).
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.activeTexture(gl.TEXTURE0);
    if (marching) this.drawMarch(cameraMatrix, zoom);
    gl.bindVertexArray(null);
  }

  private drawMarch(cameraMatrix: Float32Array, zoom: number): void {
    const { march, mine } = this.state!;
    if (march.count === 0) return;
    const gl = this.gl;
    gl.useProgram(this.march);
    gl.uniformMatrix3fv(this.mCamera, false, cameraMatrix);
    gl.uniform1f(this.mMan, march.man);
    gl.uniform1f(this.mManPx, march.man * zoom);
    gl.uniform1ui(this.mMine, mine);
    gl.uniform1i(this.mTiles, 0);
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
    gl.bindVertexArray(this.marchVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.marchBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      march.data.subarray(0, march.count * 6),
      gl.STREAM_DRAW,
    );
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6 * SOLDIERS, march.count);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteBuffer(this.quad);
    if (this.fieldTex !== null) this.gl.deleteTexture(this.fieldTex);
    this.gl.deleteProgram(this.march);
    this.gl.deleteVertexArray(this.marchVao);
    this.gl.deleteBuffer(this.marchBuf);
  }
}
