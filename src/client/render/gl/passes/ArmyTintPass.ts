/**
 * ArmyTintPass — SovNation living army: each country's troops darken its
 * own colour where they stand (see ArmyTint.ts and the engine's ArmyField).
 * One quad over the map: black at most ARMY_TINT_MAX opaque over the
 * country, i.e. its own hue at most that much darker, never black.
 */

import { createProgram, createTexture2D, shaderSrc } from "../utils/GlUtils";
import { TILE_DEFINES } from "../utils/TileCodec";
import { ARMY_TINT_MAX, ArmyTintState } from "./ArmyTint";

import fragSrc from "../shaders/army-tint/army-tint.frag.glsl?raw";
import vertSrc from "../shaders/army-tint/army-tint.vert.glsl?raw";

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

  constructor(
    private gl: WebGL2RenderingContext,
    private tileTex: WebGLTexture,
    private mapW: number,
    private mapH: number,
  ) {
    this.program = createProgram(
      gl,
      vertSrc,
      shaderSrc(fragSrc, { OWNER_MASK: TILE_DEFINES.OWNER_MASK }),
      "ArmyTintPass",
    );
    this.uCamera = gl.getUniformLocation(this.program, "uCamera");
    this.uMapSize = gl.getUniformLocation(this.program, "uMapSize");
    this.uTiles = gl.getUniformLocation(this.program, "uTiles");
    this.uField = gl.getUniformLocation(this.program, "uField");
    this.uAlpha = gl.getUniformLocation(this.program, "uAlpha");
    this.uCell = gl.getUniformLocation(this.program, "uCell");
    this.uMax = gl.getUniformLocation(this.program, "uMax");
    this.uMine = gl.getUniformLocation(this.program, "uMine");
    this.uFocus = gl.getUniformLocation(this.program, "uFocus");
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
    } else {
      gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        s.cw,
        s.ch,
        gl.RGBA_INTEGER,
        gl.UNSIGNED_SHORT,
        s.texels(),
      );
    }
    this.uploaded = s.version;
  }

  draw(cameraMatrix: Float32Array, nowMs: number): void {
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
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteBuffer(this.quad);
    if (this.fieldTex !== null) this.gl.deleteTexture(this.fieldTex);
  }
}
