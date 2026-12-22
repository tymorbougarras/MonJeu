/**
 * ZonePass — SovNation: round zones on the map, each made of one or more
 * circles drawn as a single shape (no double tint where they overlap): how
 * far the carrier or launcher under the pointer reaches, and the order being
 * aimed. They come and go softly.
 *
 * One quad per zone, the union of its circles in the fragment shader.
 */

import fragSrc from "../shaders/zone/zone.frag.glsl?raw";
import vertSrc from "../shaders/zone/zone.vert.glsl?raw";
import { createProgram } from "../utils/GlUtils";

export interface ZoneCircle {
  /** Tile, and radius in tiles. */
  x: number;
  y: number;
  r: number;
}

export interface Zone {
  circles: readonly ZoneCircle[];
  /** 0 to 1 each. */
  color: readonly [number, number, number];
  /** Opacity inside and on the line around it. */
  fill: number;
  line: number;
  /** A broken line: the zone does nothing now. */
  dashed?: boolean;
}

/** Milliseconds a layer takes to come, and to go. */
const COMES = 140;
const GOES = 180;

interface Layer {
  zones: readonly Zone[];
  /** performance.now() since when it is shown, or leaving. */
  since: number;
  leaving: boolean;
}

/** As in zone.frag.glsl; a bigger zone is drawn in several. */
const MAX_CIRCLES = 16;

export class ZonePass {
  private readonly program: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly quad: WebGLBuffer;
  private readonly uniforms: Record<
    | "uCamera"
    | "uBounds"
    | "uCircles"
    | "uCount"
    | "uColor"
    | "uFill"
    | "uLine"
    | "uDashed"
    | "uTilePx",
    WebGLUniformLocation
  >;
  private readonly circleData = new Float32Array(MAX_CIRCLES * 3);
  private readonly layers = new Map<string, Layer>();

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.program = createProgram(gl, vertSrc, fragSrc, "ZonePass");
    const at = (name: string) => gl.getUniformLocation(this.program, name)!;
    this.uniforms = {
      uCamera: at("uCamera"),
      uBounds: at("uBounds"),
      uCircles: at("uCircles"),
      uCount: at("uCount"),
      uColor: at("uColor"),
      uFill: at("uFill"),
      uLine: at("uLine"),
      uDashed: at("uDashed"),
      uTilePx: at("uTilePx"),
    };
    this.vao = gl.createVertexArray()!;
    this.quad = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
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

  /** Replaces the zones of `layer`, drawn in the order the layers came. */
  setZones(layer: string, zones: readonly Zone[]): void {
    const was = this.layers.get(layer);
    const there = was !== undefined && !was.leaving;
    if (zones.length > 0) {
      const since = there ? was.since : performance.now();
      this.layers.set(layer, { zones, since, leaving: false });
    } else if (there) {
      was.since = performance.now();
      was.leaving = true;
    }
  }

  draw(camera: Float32Array, tilePx: number): void {
    const gl = this.gl;
    let ready = false;
    const now = performance.now();
    for (const [name, { zones, since, leaving }] of this.layers) {
      const t = Math.min(1, (now - since) / (leaving ? GOES : COMES));
      if (leaving && t === 1) {
        this.layers.delete(name);
        continue;
      }
      for (const zone of zones) {
        if (zone.circles.length === 0) continue;
        if (!ready) {
          ready = true;
          gl.useProgram(this.program);
          gl.uniformMatrix3fv(this.uniforms.uCamera, false, camera);
          gl.uniform1f(this.uniforms.uTilePx, tilePx);
          gl.bindVertexArray(this.vao);
        }
        this.drawZone(zone, leaving ? 1 - t : t);
      }
    }
    if (ready) gl.bindVertexArray(null);
  }

  private drawZone(zone: Zone, shown: number): void {
    const gl = this.gl;
    const u = this.uniforms;
    gl.uniform3f(u.uColor, zone.color[0], zone.color[1], zone.color[2]);
    gl.uniform1f(u.uFill, zone.fill * shown);
    gl.uniform1f(u.uLine, zone.line * shown);
    gl.uniform1f(u.uDashed, zone.dashed === true ? 1 : 0);
    for (let from = 0; from < zone.circles.length; from += MAX_CIRCLES) {
      const circles = zone.circles.slice(from, from + MAX_CIRCLES);
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      circles.forEach((c, i) => {
        // The middle of the tile.
        const x = c.x + 0.5;
        const y = c.y + 0.5;
        this.circleData.set([x, y, c.r], i * 3);
        x0 = Math.min(x0, x - c.r - 1);
        y0 = Math.min(y0, y - c.r - 1);
        x1 = Math.max(x1, x + c.r + 1);
        y1 = Math.max(y1, y + c.r + 1);
      });
      gl.uniform3fv(u.uCircles, this.circleData);
      gl.uniform1i(u.uCount, circles.length);
      gl.uniform4f(u.uBounds, x0, y0, x1, y1);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.quad);
    this.layers.clear();
  }
}
