/**
 * GlobePass — SovNation: zoomed out past the whole flat map, the map rolls
 * up into a turning globe. The renderer draws the whole flat map into
 * `target` (equirectangular, as the Earth map is), then this pass wraps it
 * on a sphere over a starry background. `morph` 0..1 blends each vertex
 * between its flat place and its place on the ball, so zooming in unrolls
 * the globe back onto the flat map.
 */

import type { RenderTarget } from "../utils/GlUtils";
import { createProgram, createRenderTarget } from "../utils/GlUtils";

import globeFragSrc from "../shaders/globe/globe.frag.glsl?raw";
import globeVertSrc from "../shaders/globe/globe.vert.glsl?raw";
import spaceFragSrc from "../shaders/globe/space.frag.glsl?raw";
import spaceVertSrc from "../shaders/globe/space.vert.glsl?raw";

const COLS = 192;
const ROWS = 96;
/** Seconds for one turn of the globe when left alone. */
const TURN_SECONDS = 90;

export class GlobePass {
  readonly target: RenderTarget;
  /** The flat map before day/night is composited onto it. */
  readonly sceneTarget: RenderTarget;
  private globeProg: WebGLProgram;
  private spaceProg: WebGLProgram;
  private meshVao: WebGLVertexArrayObject;
  private spaceVao: WebGLVertexArrayObject;
  private indexCount: number;
  private gu: Record<string, WebGLUniformLocation | null> = {};
  private su: Record<string, WebGLUniformLocation | null> = {};
  /** Extra turn (rad) built up while the whole globe shows. */
  private spin = 0;
  private lastMs = performance.now();

  constructor(
    private gl: WebGL2RenderingContext,
    mapW: number,
    mapH: number,
  ) {
    // Half the map's width keeps the ball sharp without a huge texture.
    const tw = Math.min(4096, Math.max(512, Math.round(mapW / 2)));
    const th = Math.max(256, Math.round((tw * mapH) / mapW));
    this.target = createRenderTarget(gl, tw, th);
    this.sceneTarget = createRenderTarget(gl, tw, th);
    gl.bindTexture(gl.TEXTURE_2D, this.target.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);

    this.globeProg = createProgram(gl, globeVertSrc, globeFragSrc, "Globe");
    this.spaceProg = createProgram(gl, spaceVertSrc, spaceFragSrc, "Space");
    for (const n of [
      "uCamera",
      "uMapSize",
      "uView",
      "uMorph",
      "uFront",
      "uTilt",
      "uEdge",
      "uRadius",
      "uMap",
      "uLift",
    ]) {
      this.gu[n] = gl.getUniformLocation(this.globeProg, n);
    }
    for (const n of [
      "uView",
      "uRadius",
      "uMorph",
      "uTime",
      "uFlatBg",
      "uLift",
    ]) {
      this.su[n] = gl.getUniformLocation(this.spaceProg, n);
    }

    const verts = new Float32Array((COLS + 1) * (ROWS + 1) * 2);
    let k = 0;
    for (let r = 0; r <= ROWS; r++) {
      for (let c = 0; c <= COLS; c++) {
        verts[k++] = c / COLS;
        verts[k++] = r / ROWS;
      }
    }
    const idx = new Uint16Array(COLS * ROWS * 6);
    k = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const a = r * (COLS + 1) + c;
        const b = a + 1;
        const d = a + COLS + 1;
        const e = d + 1;
        idx[k++] = a;
        idx[k++] = d;
        idx[k++] = b;
        idx[k++] = b;
        idx[k++] = d;
        idx[k++] = e;
      }
    }
    this.indexCount = idx.length;
    this.meshVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.meshVao);
    const vb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const ib = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    this.spaceVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.spaceVao);
    const sb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, sb);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  /** Column-major world → clip matrix that shows the whole map. */
  static wholeMapMatrix(mapW: number, mapH: number): Float32Array {
    return new Float32Array([2 / mapW, 0, 0, 0, -2 / mapH, 0, -1, 1, 1]);
  }

  /**
   * Draw the globe to the bound screen. `frontLon` is the longitude at
   * the view's centre on the flat map: the ball turns from there.
   */
  draw(
    cam: Float32Array,
    mapW: number,
    mapH: number,
    viewW: number,
    viewH: number,
    morph: number,
    frontLon: number,
    flatBg: [number, number, number],
    frontLat = 0,
  ): void {
    const gl = this.gl;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastMs) / 1000);
    this.lastMs = now;
    // Turn while the whole globe shows; turn back as it unrolls, so the
    // map lands where the view is.
    if (morph > 0.97) {
      this.spin += (dt * 2 * Math.PI) / TURN_SECONDS;
    } else {
      const wrapped = Math.atan2(Math.sin(this.spin), Math.cos(this.spin));
      this.spin = wrapped * Math.max(0, 1 - dt * 3);
    }
    // A little above the centre, clear of the bottom control panel.
    const radius = Math.min(viewW, viewH) * 0.4;
    const lift = 0.07 * morph;

    gl.disable(gl.BLEND);
    gl.useProgram(this.spaceProg);
    gl.uniform2f(this.su.uView, viewW, viewH);
    gl.uniform1f(this.su.uRadius, radius);
    gl.uniform1f(this.su.uMorph, morph);
    gl.uniform1f(this.su.uTime, now / 1000);
    gl.uniform3f(this.su.uFlatBg, flatBg[0], flatBg[1], flatBg[2]);
    gl.uniform1f(this.su.uLift, lift);
    gl.bindVertexArray(this.spaceVao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.globeProg);
    gl.uniformMatrix3fv(this.gu.uCamera, false, cam);
    gl.uniform2f(this.gu.uMapSize, mapW, mapH);
    gl.uniform2f(this.gu.uView, viewW, viewH);
    gl.uniform1f(this.gu.uMorph, morph);
    gl.uniform1f(this.gu.uFront, frontLon + this.spin);
    // A little of the north shows at rest; dragging turns toward a pole.
    const tilt = Math.max(-1.5, Math.min(1.5, 0.32 + frontLat));
    gl.uniform1f(this.gu.uTilt, tilt * morph);
    gl.uniform1f(this.gu.uRadius, radius);
    // The Earth map is drawn with a dark margin of about 35 tiles at each
    // side (rounded at the corners): leave it off the ball.
    gl.uniform1f(this.gu.uEdge, Math.min(0.012, 40 / Math.max(1, mapW)));
    gl.uniform1f(this.gu.uLift, lift);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.target.tex);
    gl.uniform1i(this.gu.uMap, 0);
    gl.bindVertexArray(this.meshVao);
    gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.globeProg);
    gl.deleteProgram(this.spaceProg);
    gl.deleteVertexArray(this.meshVao);
    gl.deleteVertexArray(this.spaceVao);
    gl.deleteFramebuffer(this.target.fbo);
    gl.deleteTexture(this.target.tex);
    gl.deleteFramebuffer(this.sceneTarget.fbo);
    gl.deleteTexture(this.sceneTarget.tex);
  }
}
