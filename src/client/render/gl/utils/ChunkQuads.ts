import type { MapChunks } from "./MapChunks";

/**
 * The quads that cover a MapChunks, one instance per rectangle, for a
 * program built on map-overlay/overlay-chunks.vert.glsl.
 */
export class ChunkQuads {
  private readonly vao: WebGLVertexArrayObject;
  private readonly corners: WebGLBuffer;
  private readonly rects: WebGLBuffer;
  private count = 0;
  private version = -1;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly chunks: MapChunks,
  ) {
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.corners = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.rects = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.rects);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);
  }

  /** False when there is nothing to draw: the pass can stop there. */
  prepare(): boolean {
    if (this.version !== this.chunks.version) {
      this.version = this.chunks.version;
      const rects = new Float32Array(this.chunks.rects());
      this.count = rects.length / 4;
      if (this.count > 0) {
        const gl = this.gl;
        gl.bindBuffer(gl.ARRAY_BUFFER, this.rects);
        gl.bufferData(gl.ARRAY_BUFFER, rects, gl.DYNAMIC_DRAW);
      }
    }
    return this.count > 0;
  }

  /** The program, its uniforms and its textures are the caller's. */
  draw(): void {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.count);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.corners);
    gl.deleteBuffer(this.rects);
  }
}
