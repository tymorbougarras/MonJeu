/**
 * ArmyTintPass — SovNation living army: each country's troops darken its
 * own colour where they stand (see ArmyTint.ts and the engine's ArmyField).
 * One quad over the map: black at most ARMY_TINT_MAX opaque over the
 * country, i.e. its own hue at most that much darker, never black.
 */

import { createProgram, createTexture2D, shaderSrc } from "../utils/GlUtils";
import { TILE_DEFINES } from "../utils/TileCodec";
import { ARMY_TINT_MAX, ArmyTintState, IMPACT_MAX, Rect } from "./ArmyTint";

import fragSrc from "../shaders/army-tint/army-tint.frag.glsl?raw";
import vertSrc from "../shaders/army-tint/army-tint.vert.glsl?raw";

/** The smallest a running pixel gets on screen (px). */
const BLOCK_PX = 3;
/** Bright comets for each dark one: sparks in the current, no more. */
const BRIGHT_COMETS = 0.2;
/** How fast they run: tiles a tick, and at least this many px a second. */
const RUN_TILES = 2.2;
const RUN_PX = 130;
/** Where the count of blocks run starts over (float precision). */
const RUN_WRAP = 8192;
/** A landing's ring runs at least this far on screen (px). */
const RING_PX = 60;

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
  private flowTex: WebGLTexture | null = null;
  private flowUploaded = -1;
  private uMineAlpha: WebGLUniformLocation | null;
  private uFlow: WebGLUniformLocation | null;
  private uFlowing: WebGLUniformLocation | null;
  private uClock: WebGLUniformLocation | null;
  private uBlock: WebGLUniformLocation | null;
  private uPool: WebGLUniformLocation | null;
  private uBright: WebGLUniformLocation | null;
  private uRings: WebGLUniformLocation | null;
  private uRingCount: WebGLUniformLocation | null;
  /** The tint's clock at the last frame, and the blocks run up to then. */
  private clock = 0;
  private run = 0;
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
    this.uBright = gl.getUniformLocation(this.program, "uBright");
    this.uMine = gl.getUniformLocation(this.program, "uMine");
    this.uFocus = gl.getUniformLocation(this.program, "uFocus");
    this.uMineAlpha = gl.getUniformLocation(this.program, "uMineAlpha");
    this.uFlow = gl.getUniformLocation(this.program, "uFlow");
    this.uFlowing = gl.getUniformLocation(this.program, "uFlowing");
    this.uClock = gl.getUniformLocation(this.program, "uClock");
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
    gl.bindVertexArray(null);
  }

  /** The field to draw (kept by MapRenderer across context losses). */
  setState(state: ArmyTintState): void {
    this.state = state;
    this.uploaded = -1;
    this.flowUploaded = -1;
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

  private uploadFlow(): void {
    const s = this.state!;
    const data = s.flowTexels();
    if (s.flowVersion === this.flowUploaded) return;
    const gl = this.gl;
    const d = s.takeFlowDirty();
    if (this.flowTex === null) {
      this.flowTex = createTexture2D(gl, {
        width: s.cw,
        height: s.ch,
        internalFormat: gl.RGBA8,
        format: gl.RGBA,
        type: gl.UNSIGNED_BYTE,
        data,
        filter: gl.LINEAR,
      });
    } else {
      const r = this.flowUploaded < 0 ? wholeOf(s) : d;
      if (r !== null) {
        gl.bindTexture(gl.TEXTURE_2D, this.flowTex);
        this.send(r, s.cw, gl.RGBA, gl.UNSIGNED_BYTE, data);
      }
    }
    this.flowUploaded = s.flowVersion;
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
    const flowing = s.flowing();
    if (flowing) this.uploadFlow();
    gl.uniform1i(this.uFlowing, flowing && this.flowTex !== null ? 1 : 0);
    // A running pixel is a tile, or more of them seen from afar: never
    // under BLOCK_PX on screen.
    const block = Math.max(1, Math.ceil(BLOCK_PX / Math.max(0.01, zoom)));
    gl.uniform1f(this.uBlock, block);
    // How many blocks they have run: at least RUN_PX of screen a second.
    const speed = Math.max(RUN_TILES, RUN_PX / 10 / Math.max(0.01, zoom));
    // Added up frame by frame: a zoom changes the pace, not the place.
    const clock = s.clock(nowMs);
    const past = clock - this.clock;
    if (past > 0 && past < 20) this.run += (past * speed) / block;
    if (this.run > RUN_WRAP) this.run -= RUN_WRAP;
    this.clock = clock;
    gl.uniform1f(this.uClock, this.run);
    gl.uniform4fv(this.uPool, s.pool(nowMs));
    gl.uniform1f(this.uBright, BRIGHT_COMETS);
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
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.flowTex);
    gl.uniform1i(this.uFlow, 2);
    // Black at up to uMax opacity over the country's colour: the colour
    // times (1 - a), its own hue, darker (the overlays draw into a
    // transparent target, so a multiply blend would have nothing to scale).
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteBuffer(this.quad);
    if (this.fieldTex !== null) this.gl.deleteTexture(this.fieldTex);
    if (this.flowTex !== null) this.gl.deleteTexture(this.flowTex);
  }
}
