/**
 * RegionHighlightPass — SovNation resource regions, lit while the player
 * hovers or places a resource site: every land tile where it may stand
 * glows fluo green, tile-exact (the coast, lakes and rivers cut the light),
 * with a brighter rim and a slow shimmer. Regions already full are grey.
 */

import type { RegionMask } from "../../types";
import { createProgram } from "../utils/GlUtils";

import fragSrc from "../shaders/region-highlight/region-highlight.frag.glsl?raw";
import vertSrc from "../shaders/region-highlight/region-highlight.vert.glsl?raw";

export class RegionHighlightPass {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private tex: WebGLTexture;
  private mask: RegionMask | null = null;
  private uCamera: WebGLUniformLocation;
  private uBox: WebGLUniformLocation;
  private uMask: WebGLUniformLocation;
  private uTime: WebGLUniformLocation;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.program = createProgram(gl, vertSrc, fragSrc, "RegionHighlightPass");
    const u = (name: string) => gl.getUniformLocation(this.program, name)!;
    this.uCamera = u("uCamera");
    this.uBox = u("uBox");
    this.uMask = u("uMask");
    this.uTime = u("uTime");
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  setMask(mask: RegionMask | null): void {
    this.mask = mask !== null && mask.w > 0 && mask.h > 0 ? mask : null;
    if (this.mask === null) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      this.mask.w,
      this.mask.h,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      this.mask.data,
    );
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  draw(cameraMatrix: Float32Array): void {
    const m = this.mask;
    if (m === null) return;
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
    gl.uniform1f(this.uTime, performance.now() / 1000);
    gl.uniform4f(this.uBox, m.x0, m.y0, m.w, m.h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.uniform1i(this.uMask, 0);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteTexture(this.tex);
  }
}
