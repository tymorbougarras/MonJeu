/**
 * StudyMap — the ground of the study view, in one draw: it takes the place of
 * the land, the countries' colours, their borders and all that lives there.
 */

import { currentDa } from "../../../sovnation/Da";
import borderVertSrc from "../shaders/day-night/border-stamp.vert.glsl?raw";
import mapFragSrc from "../shaders/study/map.frag.glsl?raw";
import { getPaletteSize } from "../utils/ColorUtils";
import {
  createMapQuad,
  createProgram,
  createTexture2D,
  shaderSrc,
  uniformsOf,
} from "../utils/GlUtils";
import { TILE_DEFINES } from "../utils/TileCodec";
import { STUDY_LOOKS, TIES } from "./Looks";

const FRIENDLY = 1;
/** Seconds the others take to fade most of the way, or to come back. */
const FADE = 0.07;

export class StudyMap {
  private readonly program: WebGLProgram;
  private readonly at: ReturnType<typeof uniformsOf>;
  private readonly vao: WebGLVertexArrayObject;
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
  ) {
    this.program = createProgram(
      gl,
      borderVertSrc,
      shaderSrc(mapFragSrc, { OWNER_MASK: TILE_DEFINES.OWNER_MASK }),
      "StudyMap",
    );
    this.at = uniformsOf(gl, this.program);
    this.vao = createMapQuad(gl, mapW, mapH);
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

  /** `zoom`: CSS pixels a tile. */
  draw(camera: Float32Array, zoom: number): void {
    const terrain = this.terrainTex();
    if (terrain === null) return;
    this.fade();
    if (this.tiesStale) this.tell();
    const { gl, at } = this;
    const look = STUDY_LOOKS[currentDa()];
    gl.clearColor(...look.sea, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.BLEND);
    gl.useProgram(this.program);
    [this.tileTex, terrain, this.paletteTex, this.tiesTex].forEach((tex, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
    });
    ["uTiles", "uTerrain", "uPalette", "uTies"].forEach((name, i) =>
      gl.uniform1i(at(name), i),
    );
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
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteTexture(this.tiesTex);
  }
}
