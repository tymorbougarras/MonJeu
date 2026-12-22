/**
 * NightCompositePass — scene capture + day/night composite.
 *
 * Owns the scene capture FBO: terrain + territory render into it when
 * day/night is enabled. Composites the captured scene with a blurred
 * lightmap: output = scene * min(ambient + lightmap, 1.2).
 *
 * In full daylight the composite gives back the scene as it is: the renderer
 * then draws straight to the screen and skips the lightmap (isFullDayInView).
 */

import type { RenderSettings } from "../RenderSettings";
import { type Daylight, isFullDay, type SunState } from "../utils/SunPosition";

/** How dark full night is: dark enough for city lights, light enough to play. */
const NIGHT_AMBIENT = 0.42;
import { createFullscreenQuad, createProgram } from "../utils/GlUtils";

import compositeFragSrc from "../shaders/day-night/composite.frag.glsl?raw";
import fullscreenVertSrc from "../shaders/shared/fullscreen.vert.glsl?raw";

export class NightCompositePass {
  private gl: WebGL2RenderingContext;
  private settings: RenderSettings;

  // Composite program
  private compositeProg: WebGLProgram;
  private uCompositeAmbient: WebGLUniformLocation;
  private uSunMode: WebGLUniformLocation | null;
  private uSun: WebGLUniformLocation | null;
  private uCamera: WebGLUniformLocation | null;
  private uMapSize: WebGLUniformLocation | null;
  private uNightAmbient: WebGLUniformLocation | null;
  private uSmooth: WebGLUniformLocation | null;
  /** A smooth terminator instead of the flat map's pixel-art bands. */
  private smooth = false;
  private sun: SunState = { mode: "off" };
  private quadVao: WebGLVertexArrayObject;

  constructor(gl: WebGL2RenderingContext, settings: RenderSettings) {
    this.gl = gl;
    this.settings = settings;

    // --- Composite program ---
    this.compositeProg = createProgram(
      gl,
      fullscreenVertSrc,
      compositeFragSrc,
      "NightCompositePass",
    );
    this.uCompositeAmbient = gl.getUniformLocation(
      this.compositeProg,
      "uAmbient",
    )!;
    this.uSunMode = gl.getUniformLocation(this.compositeProg, "uSunMode");
    this.uSmooth = gl.getUniformLocation(this.compositeProg, "uSmooth");
    this.uSun = gl.getUniformLocation(this.compositeProg, "uSun");
    this.uCamera = gl.getUniformLocation(this.compositeProg, "uCamera");
    this.uMapSize = gl.getUniformLocation(this.compositeProg, "uMapSize");
    this.uNightAmbient = gl.getUniformLocation(
      this.compositeProg,
      "uNightAmbient",
    );
    gl.useProgram(this.compositeProg);
    gl.uniform1i(gl.getUniformLocation(this.compositeProg, "uSceneTex"), 0);
    gl.uniform1i(gl.getUniformLocation(this.compositeProg, "uLightTex"), 1);

    // --- Fullscreen quad ---
    this.quadVao = createFullscreenQuad(gl);
  }

  // -------------------------------------------------------------------------
  // Ambient
  // -------------------------------------------------------------------------

  getAmbient(): number {
    if (this.sun.mode === "night") return NIGHT_AMBIENT;
    return this.settings.lighting.ambient;
  }

  /** The light for what is drawn over the composite. */
  daylight(composited: boolean): Daylight {
    return {
      sun: this.sun,
      ambient: composited ? this.getAmbient() : 1,
      night: NIGHT_AMBIENT,
    };
  }

  /** The sun to light the map with this frame (SovNation day/night). */
  setSun(sun: SunState): void {
    this.sun = sun;
  }

  /**
   * The globe wraps the map on a ball, where the flat map's stepped
   * terminator reads as stripes: it draws a smooth one instead.
   */
  setSmoothTerminator(smooth: boolean): void {
    this.smooth = smooth;
  }

  /** True when the sun darkens some of the map, so compositing must run. */
  isSunActive(): boolean {
    return this.sun.mode === "sun" || this.sun.mode === "night";
  }

  /**
   * True when `cameraMatrix` shows only land and sea in full daylight, where
   * compositing gives back the very scene it was given.
   */
  isFullDayInView(
    cameraMatrix: Float32Array,
    mapW: number,
    mapH: number,
  ): boolean {
    if (this.sun.mode !== "sun") return false;
    // World → clip, column by column: x' = m0·x + m6, y' = m4·y + m7.
    const across = (clip: number) =>
      (clip - cameraMatrix[6]) / cameraMatrix[0] / mapW;
    const down = (clip: number) =>
      (clip - cameraMatrix[7]) / cameraMatrix[4] / mapH;
    return isFullDay(
      this.sun,
      Math.min(across(-1), across(1)),
      Math.min(down(-1), down(1)),
      Math.max(across(-1), across(1)),
      Math.max(down(-1), down(1)),
    );
  }

  // -------------------------------------------------------------------------
  // Composite: scene * (ambient + lightmap) → screen
  // -------------------------------------------------------------------------

  /** Pure combiner — receives captured scene + lightmap textures, outputs to screen. */
  draw(
    sceneTex: WebGLTexture,
    lightmapTex: WebGLTexture,
    cameraMatrix?: Float32Array,
    mapW = 1,
    mapH = 1,
  ): void {
    const gl = this.gl;
    gl.disable(gl.BLEND);

    gl.useProgram(this.compositeProg);
    gl.uniform1f(this.uCompositeAmbient, this.getAmbient());
    const sun = this.sun;
    gl.uniform1i(this.uSunMode, sun.mode === "sun" && cameraMatrix ? 1 : 0);
    gl.uniform1i(this.uSmooth, this.smooth ? 1 : 0);
    gl.uniform1f(this.uNightAmbient, NIGHT_AMBIENT);
    if (sun.mode === "sun" && cameraMatrix) {
      gl.uniform2f(this.uSun, sun.longitude, sun.declination);
      gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
      gl.uniform2f(this.uMapSize, mapW, mapH);
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, lightmapTex);

    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.compositeProg);
    gl.deleteVertexArray(this.quadVao);
  }
}
