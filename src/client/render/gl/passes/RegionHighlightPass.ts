/**
 * RegionHighlightPass — SovNation resource regions, lit while the player
 * places a resource site: where it may stand, which regions are full, and
 * where the player already has sites. One rounded box per region.
 */

import type { RegionHighlight } from "../../types";
import { createProgram } from "../utils/GlUtils";

import fragSrc from "../shaders/region-highlight/region-highlight.frag.glsl?raw";
import vertSrc from "../shaders/region-highlight/region-highlight.vert.glsl?raw";

const COLORS: Record<RegionHighlight["state"], [number, number, number]> = {
  open: [0.84, 0.71, 0.42],
  held: [0.62, 0.38, 0.92],
  full: [0.55, 0.55, 0.58],
};

export class RegionHighlightPass {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private regions: readonly RegionHighlight[] = [];
  private uCamera: WebGLUniformLocation;
  private uBox: WebGLUniformLocation;
  private uColor: WebGLUniformLocation;
  private uTime: WebGLUniformLocation;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.program = createProgram(gl, vertSrc, fragSrc, "RegionHighlightPass");
    const u = (name: string) => gl.getUniformLocation(this.program, name)!;
    this.uCamera = u("uCamera");
    this.uBox = u("uBox");
    this.uColor = u("uColor");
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
  }

  setRegions(regions: readonly RegionHighlight[]): void {
    this.regions = regions;
  }

  draw(cameraMatrix: Float32Array): void {
    if (this.regions.length === 0) return;
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
    gl.uniform1f(this.uTime, performance.now() / 1000);
    gl.bindVertexArray(this.vao);
    for (const r of this.regions) {
      gl.uniform4f(this.uBox, r.x0, r.y0, r.x1, r.y1);
      const [cr, cg, cb] = COLORS[r.state];
      gl.uniform3f(this.uColor, cr, cg, cb);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.vao);
  }
}
