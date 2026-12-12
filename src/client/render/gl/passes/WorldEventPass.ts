/**
 * WorldEventPass — the SovNation world events (pirates, hurricanes…) on the
 * map: one procedural animation per kind over the event's zone (see
 * world-event.frag.glsl), a gold ring closing in while it is announced, a
 * shockwave when it strikes, and a fade when it ends.
 *
 * A handful of events at most: one quad each.
 */

import type { WorldEventVisual } from "../../types";
import { createProgram } from "../utils/GlUtils";

import fragSrc from "../shaders/world-event/world-event.frag.glsl?raw";
import vertSrc from "../shaders/world-event/world-event.vert.glsl?raw";

/** Seconds a fade in or out lasts. */
const FADE_SECONDS = 1.5;

export class WorldEventPass {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private events: readonly WorldEventVisual[] = [];

  private uCamera: WebGLUniformLocation;
  private uCenter: WebGLUniformLocation;
  private uRadius: WebGLUniformLocation;
  private uKind: WebGLUniformLocation;
  private uTime: WebGLUniformLocation;
  private uWarn: WebGLUniformLocation;
  private uStrike: WebGLUniformLocation;
  private uFade: WebGLUniformLocation;
  private uSeed: WebGLUniformLocation;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.program = createProgram(gl, vertSrc, fragSrc, "WorldEventPass");
    const u = (name: string) => gl.getUniformLocation(this.program, name)!;
    this.uCamera = u("uCamera");
    this.uCenter = u("uCenter");
    this.uRadius = u("uRadius");
    this.uKind = u("uKind");
    this.uTime = u("uTime");
    this.uWarn = u("uWarn");
    this.uStrike = u("uStrike");
    this.uFade = u("uFade");
    this.uSeed = u("uSeed");

    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const quadBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  setEvents(events: readonly WorldEventVisual[]): void {
    this.events = events;
  }

  draw(cameraMatrix: Float32Array): void {
    if (this.events.length === 0) return;
    const gl = this.gl;
    const now = performance.now();
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
    gl.bindVertexArray(this.vao);
    for (const e of this.events) {
      if (e.radius <= 0) continue;
      const sinceWarn = (now - e.warnedAt) / 1000;
      const sinceStrike = e.struckAt === null ? -1 : (now - e.struckAt) / 1000;
      const sinceEnd = e.endedAt === null ? -1 : (now - e.endedAt) / 1000;
      if (sinceEnd > FADE_SECONDS) continue;
      const warn =
        e.struckAt === null
          ? Math.min(1, sinceWarn / 0.6)
          : Math.max(0, 1 - sinceStrike / 0.6);
      let fade = sinceStrike < 0 ? 0 : Math.min(1, sinceStrike / FADE_SECONDS);
      if (sinceEnd >= 0) fade *= Math.max(0, 1 - sinceEnd / FADE_SECONDS);
      gl.uniform2f(this.uCenter, e.x, e.y);
      gl.uniform1f(this.uRadius, e.radius);
      gl.uniform1i(this.uKind, e.kind);
      // The clock starts at the warning, so patterns don't jump at the strike.
      gl.uniform1f(this.uTime, sinceWarn + e.id * 7.3);
      gl.uniform1f(this.uWarn, warn);
      gl.uniform1f(this.uStrike, sinceStrike);
      gl.uniform1f(this.uFade, fade);
      gl.uniform1f(this.uSeed, (e.id * 0.618) % 17);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vao);
  }
}
