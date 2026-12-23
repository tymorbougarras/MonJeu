/**
 * KeptPicture: a layer painted aside, then laid on the screen as it is.
 *
 * The layers made of the map's own pixels work each of them out once per pixel
 * of the SCREEN: 16 times over for a tile of 4 by 4, and again at every frame
 * though they change a few times a second. Painted aside, up close it takes a
 * pixel per tile (or half a tile), and lasts for as long as it looks the same.
 */

import vertSrc from "../shaders/map-overlay/overlay.vert.glsl?raw";
import fragSrc from "../shaders/shared/kept.frag.glsl?raw";
import {
  createMapQuad,
  createProgram,
  createRenderTarget,
  type RenderTarget,
} from "./GlUtils";

/** What a layer is painted for: the camera (tiles to clip) and its canvas. */
export interface Sight {
  camera: Float32Array;
  width: number;
  height: number;
}

/** A part of the map, tiles. */
interface Window {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** How many times lighter the painting must be to be done tile by tile. */
const WORTH = 1.5;
/** The room left round the view, a share of it, for a camera that moves. */
const SPARE = 0.1;

export class KeptPicture {
  private readonly program: WebGLProgram;
  private readonly uCamera: WebGLUniformLocation | null;
  private readonly uWindow: WebGLUniformLocation | null;
  private readonly quad: WebGLVertexArrayObject;
  private target: RenderTarget | null = null;
  /** What the target holds: for which look, and where. Null for nothing. */
  private held: { key: string; fine: number; window: Window } | null = null;
  /** The frame before: what it looked like, and for how many frames. */
  private last = "";
  private lasted = 0;
  /** ... and how many the look before that one lasted. */
  private usual = 0;
  private shown = false;
  /** The look it was last asked for, and since when. */
  private key = "";
  private since = -Infinity;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly mapW: number,
    private readonly mapH: number,
    name: string,
    /** Milliseconds a look lasts at least, for one that changes for ever. */
    private readonly atLeast = 0,
  ) {
    this.program = createProgram(gl, vertSrc, fragSrc, name);
    this.uCamera = gl.getUniformLocation(this.program, "uCamera");
    this.uWindow = gl.getUniformLocation(this.program, "uWindow");
    gl.useProgram(this.program);
    gl.uniform1i(gl.getUniformLocation(this.program, "uPicture"), 0);
    this.quad = createMapQuad(gl, mapW, mapH);
  }

  /**
   * Paints the layer aside for this frame, if that is less work than on
   * screen. To be called before anything is drawn there.
   *
   * @param fine its pixels across a tile up close, where it has no smaller
   * @param look changes whenever it does, the camera aside
   * @param paint draws it for a camera, on what is bound, with no blending
   */
  prepare(
    sight: Sight,
    fine: number,
    look: string,
    paint: (camera: Float32Array) => void,
  ): void {
    const { camera, width, height } = sight;
    const key = this.unhurried(look);
    const perTile = (Math.abs(camera[0]) * width) / 2;
    if (perTile * perTile >= WORTH * fine * fine) {
      this.countFrames(`${key} ${fine}`);
      this.shown = true;
      const view = this.viewOf(camera);
      const { held } = this;
      if (held?.key === key && held.fine === fine && covers(held.window, view))
        return;
      // Room to spare is of no use to a picture that lasts a frame.
      const spare = this.usual > 1 ? SPARE : 0;
      this.paintWindow(this.widened(view, spare), fine, key, paint);
      return;
    }
    // From afar its pixels are those of the screen: worth it only for those
    // that see it again.
    const seen = `${key} ${camera.join()} ${width} ${height}`;
    this.countFrames(seen);
    this.shown = this.lasted > 1 || this.usual > 2;
    if (!this.shown || this.held?.key === seen) return;
    this.onTarget(width, height, () => paint(camera));
    const nowhere = { x0: 0, y0: 0, x1: 0, y1: 0 };
    this.held = { key: seen, fine: 0, window: nowhere };
  }

  /** Lays it on what is bound; false when the layer has to draw itself. */
  draw(camera: Float32Array): boolean {
    if (!this.shown || this.held === null || this.target === null) return false;
    const { gl, held } = this;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, camera);
    gl.uniform3f(this.uWindow, held.window.x0, held.window.y0, held.fine);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.target.tex);
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    return true;
  }

  /** Whatever it shows has to be painted again. */
  forget(): void {
    this.held = null;
  }

  /** `look`, or the one before as long as it has to last. */
  private unhurried(look: string): string {
    const now = performance.now();
    if (look !== this.key && now - this.since >= this.atLeast) {
      this.key = look;
      this.since = now;
    }
    return this.key;
  }

  private countFrames(look: string): void {
    if (look === this.last) {
      this.lasted++;
      return;
    }
    this.usual = this.lasted;
    this.last = look;
    this.lasted = 1;
  }

  /** The part of the map that the camera sees, whole tiles. */
  private viewOf(camera: Float32Array): Window {
    const across = [-1, 1].map((clip) => (clip - camera[6]) / camera[0]);
    const down = [-1, 1].map((clip) => (clip - camera[7]) / camera[4]);
    return this.onMap({
      x0: Math.min(...across),
      y0: Math.min(...down),
      x1: Math.max(...across),
      y1: Math.max(...down),
    });
  }

  private widened({ x0, y0, x1, y1 }: Window, by: number): Window {
    const w = (x1 - x0) * by;
    const h = (y1 - y0) * by;
    return this.onMap({ x0: x0 - w, y0: y0 - h, x1: x1 + w, y1: y1 + h });
  }

  private onMap({ x0, y0, x1, y1 }: Window): Window {
    const { mapW, mapH } = this;
    const left = Math.min(mapW - 1, Math.max(0, Math.floor(x0)));
    const top = Math.min(mapH - 1, Math.max(0, Math.floor(y0)));
    return {
      x0: left,
      y0: top,
      x1: Math.max(left + 1, Math.min(mapW, Math.ceil(x1))),
      y1: Math.max(top + 1, Math.min(mapH, Math.ceil(y1))),
    };
  }

  private paintWindow(
    window: Window,
    fine: number,
    key: string,
    paint: (camera: Float32Array) => void,
  ): void {
    const { x0, y0, x1, y1 } = window;
    const sx = 2 / (x1 - x0);
    const sy = 2 / (y1 - y0);
    const camera = new Float32Array([
      sx,
      0,
      0,
      0,
      sy,
      0,
      -1 - x0 * sx,
      -1 - y0 * sy,
      1,
    ]);
    this.onTarget((x1 - x0) * fine, (y1 - y0) * fine, () => paint(camera));
    this.held = { key, fine, window };
  }

  /** Runs `paint` on a target of at least this size, in its first corner. */
  private onTarget(w: number, h: number, paint: () => void): void {
    const gl = this.gl;
    const { target } = this;
    if (target === null || target.w < w || target.h < h) {
      this.freeTarget();
      this.target = createRenderTarget(
        gl,
        roomy(Math.max(w, target?.w ?? 0)),
        roomy(Math.max(h, target?.h ?? 0)),
      );
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target!.fbo);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.BLEND);
    paint();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private freeTarget(): void {
    if (this.target === null) return;
    this.gl.deleteFramebuffer(this.target.fbo);
    this.gl.deleteTexture(this.target.tex);
    this.target = null;
  }

  dispose(): void {
    this.freeTarget();
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.quad);
  }
}

function covers(window: Window, view: Window): boolean {
  return (
    window.x0 <= view.x0 &&
    window.y0 <= view.y0 &&
    window.x1 >= view.x1 &&
    window.y1 >= view.y1
  );
}

/** In steps, so that a camera on its way doesn't ask for a new one each time. */
function roomy(size: number): number {
  return Math.ceil(size / 128) * 128;
}
