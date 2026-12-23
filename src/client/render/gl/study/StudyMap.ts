/**
 * StudyMap — the ground of the study view, in one draw: it takes the place of
 * the land, the countries' colours, their borders and all that lives there.
 */

import { currentDa } from "../../../sovnation/Da";
import mapVertSrc from "../shaders/map-overlay/overlay.vert.glsl?raw";
import screenVertSrc from "../shaders/shared/fullscreen-no-uv.vert.glsl?raw";
import keptFragSrc from "../shaders/study/kept.frag.glsl?raw";
import mapFragSrc from "../shaders/study/map.frag.glsl?raw";
import { getPaletteSize } from "../utils/ColorUtils";
import {
  createFullscreenQuad,
  createMapQuad,
  createProgram,
  createTexture2D,
  type RenderTarget,
  shaderSrc,
  uniformsOf,
} from "../utils/GlUtils";
import { TILE_DEFINES } from "../utils/TileCodec";
import { STUDY_LOOKS, TIES } from "./Looks";

const FRIENDLY = 1;
/** Seconds the others take to fade most of the way, or to come back. */
const FADE = 0.07;
/** Seconds the same picture is shown for, when nothing but the land changes. */
const REST = 0.25;

export class StudyMap {
  private readonly program: WebGLProgram;
  private readonly at: ReturnType<typeof uniformsOf>;
  private readonly vao: WebGLVertexArrayObject;
  private readonly keptProgram: WebGLProgram;
  private readonly keptIn: ReturnType<typeof uniformsOf>;
  private readonly screen: WebGLVertexArrayObject;
  private readonly tiesTex: WebGLTexture;
  private readonly ties = new Uint8Array(getPaletteSize() * 4);
  private tiesStale = true;

  private mine = 0;
  private relations: Uint8Array = new Uint8Array(0);
  private relationSize = 0;
  private wars: ReadonlySet<number> = new Set();
  private wanted = 0;
  private looked = 0;
  private looking = 0;
  private lookedAt = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly tileTex: WebGLTexture,
    private readonly paletteTex: WebGLTexture,
    private readonly terrainTex: () => WebGLTexture | null,
    private readonly mapW: number,
    private readonly mapH: number,
    private readonly earthTex: () => WebGLTexture | null,
  ) {
    this.program = createProgram(
      gl,
      mapVertSrc,
      shaderSrc(mapFragSrc, { OWNER_MASK: TILE_DEFINES.OWNER_MASK }),
      "StudyMap",
    );
    this.at = uniformsOf(gl, this.program);
    this.vao = createMapQuad(gl, mapW, mapH);
    this.keptProgram = createProgram(
      ...([gl, screenVertSrc, keptFragSrc, "StudyMap.kept"] as const),
    );
    this.keptIn = uniformsOf(gl, this.keptProgram);
    this.screen = createFullscreenQuad(gl);
    this.tiesTex = createTexture2D(gl, {
      width: getPaletteSize(),
      height: 1,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      data: this.ties,
      filter: gl.NEAREST,
    });
  }

  setLocalPlayer(smallID: number): void {
    this.mine = smallID;
    this.tiesStale = true;
  }

  setRelations(relations: Uint8Array, size: number): void {
    this.relations = relations;
    this.relationSize = size;
    this.tiesStale = true;
  }

  /** The countries the player is at war with. */
  setWars(wars: ReadonlySet<number>): void {
    if (
      wars.size === this.wars.size &&
      [...wars].every((w) => this.wars.has(w))
    )
      return;
    this.wars = wars;
    this.tiesStale = true;
  }

  /** The country under the cursor, 0 for none. */
  look(owner: number): void {
    this.wanted = owner;
  }

  /** How far the others have faded, 0 to 1, and whose colours stay. */
  focus(): { looked: number; looking: number } {
    return { looked: this.looked, looking: this.looking };
  }

  private fade(): void {
    const now = performance.now() / 1000;
    const step = 1 - Math.exp(-Math.min(0.1, now - this.lookedAt) / FADE);
    this.lookedAt = now;
    if (this.wanted !== 0) this.looked = this.wanted;
    const goal = this.wanted === 0 ? 0 : 1;
    this.looking += (goal - this.looking) * step;
    if (Math.abs(goal - this.looking) < 0.01) this.looking = goal;
  }

  private tell(): void {
    this.tiesStale = false;
    const { ties, mine, relations, relationSize: size } = this;
    ties.fill(0);
    if (mine > 0) {
      for (let owner = 1; owner < getPaletteSize(); owner++) {
        const friend =
          mine < size &&
          owner < size &&
          relations[mine * size + owner] === FRIENDLY;
        const tie =
          owner === mine
            ? TIES.mine
            : this.wars.has(owner)
              ? TIES.war
              : friend
                ? TIES.ally
                : null;
        if (tie === null) continue;
        ties.set([...tie.map((v) => Math.round(v * 255)), 255], owner * 4);
      }
    }
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.tiesTex);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      ...([0, 0, 0, getPaletteSize(), 1] as const),
      ...([gl.RGBA, gl.UNSIGNED_BYTE, ties] as const),
    );
  }

  /** What the frame before showed, and what is kept aside since when. */
  private last = "";
  private kept = "";
  private keptAt = 0;

  /**
   * On screen, all of it. As soon as the camera rests it is painted `aside`,
   * a picture as large as the screen, that does for a while: the land changes
   * hands ten times a second at most.
   */
  show(camera: Float32Array, zoom: number, aside: RenderTarget): void {
    const { gl } = this;
    const { w, h, fbo, tex } = aside;
    this.fade();
    const now = performance.now() / 1000;
    const sight = [
      ...[...camera, w, h, currentDa(), this.looked, this.looking],
    ].join();
    const rests = sight === this.last && !this.tiesStale;
    this.last = sight;
    if (!rests) {
      this.kept = "";
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      this.paint(camera, zoom);
      return;
    }
    if (this.kept !== sight || now - this.keptAt > REST) {
      this.kept = sight;
      this.keptAt = now;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, w, h);
      this.paint(camera, zoom);
    }
    // Drawn, not copied: a browser clears the screen at the first drawing of
    // a frame, and a copy made before that is lost.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.useProgram(this.keptProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(this.keptIn("uKept"), 0);
    gl.bindVertexArray(this.screen);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  /** The view closes: others paint on what it had aside. */
  forget(): void {
    this.last = "";
  }

  /** On what is bound. `zoom`: CSS pixels a tile. */
  draw(camera: Float32Array, zoom: number): void {
    this.fade();
    this.paint(camera, zoom);
  }

  private paint(camera: Float32Array, zoom: number): void {
    const terrain = this.terrainTex();
    if (terrain === null) return;
    if (this.tiesStale) this.tell();
    const { gl, at } = this;
    const look = STUDY_LOOKS[currentDa()];
    gl.clearColor(...look.sea, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.BLEND);
    gl.useProgram(this.program);
    const earth = this.earthTex();
    [this.tileTex, terrain, this.paletteTex, this.tiesTex, earth].forEach(
      (tex, i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, tex);
      },
    );
    ["uTiles", "uTerrain", "uPalette", "uTies", "uWorld"].forEach((name, i) =>
      gl.uniform1i(at(name), i),
    );
    gl.uniform1f(at("uEarth"), earth === null ? 0 : 1);
    gl.uniformMatrix3fv(at("uCamera"), false, camera);
    gl.uniform2i(at("uMapSize"), this.mapW, this.mapH);
    gl.uniform1f(at("uPx"), 1 / zoom);
    gl.uniform3f(at("uSea"), ...look.sea);
    gl.uniform3f(at("uShallows"), ...look.shallows);
    gl.uniform3f(at("uLand"), ...look.land);
    gl.uniform3f(at("uRock"), ...look.rock);
    gl.uniform3f(at("uInk"), ...look.ink);
    gl.uniform3f(at("uVeil"), ...look.veil);
    gl.uniform1f(at("uColour"), look.colour);
    gl.uniform1f(at("uLight"), look.light);
    gl.uniform1ui(at("uLooked"), this.looked);
    gl.uniform1f(at("uLooking"), this.looking);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.gl.deleteProgram(this.keptProgram);
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteVertexArray(this.screen);
    this.gl.deleteTexture(this.tiesTex);
  }
}
