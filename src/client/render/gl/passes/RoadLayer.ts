/**
 * RoadLayer — draws the roads of Roads.ts, with their bridges, their cars and
 * their cables. The roads lie on the land and darken with it; the rest is
 * drawn with what stands on the map. Cars are nowhere but in the shader: what
 * drives past a pixel follows from the clock and the place alone.
 */

import type { Span } from "../places/Plan";
import { COMES } from "../seasons/Soil";
import roadFragSrc from "../shaders/places/road.frag.glsl?raw";
import roadVertSrc from "../shaders/places/road.vert.glsl?raw";
import laidSrc from "../shaders/seasons/laid.glsl?raw";
import { createProgram, shaderSrc } from "../utils/GlUtils";
import type { Daylight } from "../utils/SunPosition";
import type { LaidPicture } from "./SeasonsPass";

const FLOATS = 10;
/** What is drawn at a time (road.vert.glsl). */
const enum Part {
  Roads = 0,
  Bridges = 1,
  Cars = 2,
  Cables = 3,
}

export class RoadLayer {
  private readonly program: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly buf: WebGLBuffer;
  private readonly at = new Map<string, WebGLUniformLocation | null>();
  private data = new Float32Array(256 * FLOATS);
  private count = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    quad: WebGLBuffer,
    private readonly tileTex: WebGLTexture,
    private readonly paints: WebGLTexture,
    private readonly mapW: number,
    private readonly mapH: number,
    defines: Record<string, number>,
  ) {
    this.program = createProgram(
      gl,
      shaderSrc(roadVertSrc, defines),
      shaderSrc(roadFragSrc.replace("#include_laid", laidSrc), {
        ...defines,
        COMES,
      }),
      "RoadLayer",
    );
    this.vao = gl.createVertexArray()!;
    this.buf = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    [4, 4, 2].forEach((size, i) => {
      gl.enableVertexAttribArray(1 + i);
      const from = i * 16;
      gl.vertexAttribPointer(1 + i, size, gl.FLOAT, false, FLOATS * 4, from);
      gl.vertexAttribDivisor(1 + i, 1);
    });
    gl.bindVertexArray(null);
  }

  /** What there is to draw from now on, the lesser roads first. */
  send(spans: Span[]): void {
    spans.sort((a, b) => a.grade - b.grade);
    this.count = spans.length;
    if (spans.length === 0) return;
    const need = spans.length * FLOATS;
    if (this.data.length < need) this.data = new Float32Array(need * 1.5);
    const { data, gl } = this;
    spans.forEach((s, i) => {
      const looks =
        s.kind +
        (s.grade << 2) +
        (s.wide << 4) +
        ((s.left ? 1 : 0) << 7) +
        (s.material << 8) +
        (s.style << 14);
      const more = Math.round(s.least * 4) + (s.busy << 5) + (s.seed << 9);
      const when = s.gone !== 0 ? -s.gone : s.born;
      data.set(
        [s.ax, s.ay, s.bx, s.by, s.cutA, s.cutB, s.along, when, looks, more],
        i * FLOATS,
      );
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, need), gl.DYNAMIC_DRAW);
  }

  /** The roads, on the land. */
  drawRoads(camera: Float32Array, now: number, zoom: number): void {
    this.draw(Part.Roads, camera, now, zoom, 0, null);
  }

  /** Over the shore. */
  drawBridges(
    camera: Float32Array,
    now: number,
    zoom: number,
    game: number,
    light: Daylight,
  ): void {
    this.draw(Part.Bridges, camera, now, zoom, game, light);
  }

  drawCars(
    camera: Float32Array,
    now: number,
    zoom: number,
    game: number,
    light: Daylight,
    laid: LaidPicture | null,
  ): void {
    this.draw(Part.Cars, camera, now, zoom, game, light, laid);
  }

  drawCables(
    camera: Float32Array,
    now: number,
    zoom: number,
    light: Daylight,
  ): void {
    this.draw(Part.Cables, camera, now, zoom, 0, light);
  }

  private uniform(name: string): WebGLUniformLocation | null {
    let at = this.at.get(name);
    if (at === undefined) {
      at = this.gl.getUniformLocation(this.program, name);
      this.at.set(name, at);
    }
    return at;
  }

  private draw(
    part: Part,
    camera: Float32Array,
    now: number,
    zoom: number,
    game: number,
    light: Daylight | null,
    laid: LaidPicture | null = null,
  ): void {
    if (this.count === 0) return;
    const { gl } = this;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uniform("uCamera"), false, camera);
    gl.uniform1f(this.uniform("uNow"), now);
    gl.uniform1f(this.uniform("uZoom"), zoom);
    gl.uniform1f(this.uniform("uGame"), game);
    gl.uniform1i(this.uniform("uPart"), part);
    gl.uniform2f(this.uniform("uMapSize"), this.mapW, this.mapH);
    const sun = light?.sun.mode === "sun" ? light.sun : null;
    gl.uniform1i(this.uniform("uSunMode"), sun === null ? 0 : 1);
    if (sun !== null) {
      gl.uniform2f(this.uniform("uSun"), sun.longitude, sun.declination);
    }
    // On the land, the night comes over it with everything else.
    gl.uniform1f(this.uniform("uAmbient"), light?.ambient ?? 1);
    gl.uniform1f(this.uniform("uNightAmbient"), light?.night ?? 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
    gl.uniform1i(this.uniform("uTiles"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.paints);
    gl.uniform1i(this.uniform("uPaints"), 1);
    // Never read without one, but a picture of whole numbers left there by
    // another pass would have the whole drawing refused.
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, laid?.picture ?? this.paints);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.uniform("uLaid"), 2);
    gl.uniform1i(this.uniform("uCovered"), laid === null ? 0 : 1);
    gl.uniform1f(this.uniform("uSecond"), laid?.second ?? 0);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.count);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteBuffer(this.buf);
  }
}
