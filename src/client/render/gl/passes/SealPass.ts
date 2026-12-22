/**
 * SealPass — an embargo seen from afar: a broken line on the water along the
 * coast round each port of the country. From closer the booms show instead,
 * and nothing is drawn.
 */

import type { UnitState } from "../../types";
import { UT_PORT } from "../../types";
import { AreaQuad, meets } from "../influence/AreaQuad";
import {
  type Area,
  type InfluenceBoard,
  isClose,
} from "../influence/InfluenceBoard";
import { FAR, sealAt } from "../influence/seal";
import { effectPixel } from "../utils/EffectPixel";
import { createProgram, shaderSrc, uniformsOf } from "../utils/GlUtils";
import { TILE_DEFINES } from "../utils/TileCodec";

import landVertSrc from "../shaders/influence/land.vert.glsl?raw";
import sealFragSrc from "../shaders/influence/seal.frag.glsl?raw";

/** It gives way to the booms between these zooms. */
const GOES = [2.2, 3] as const;
/** How strong it is, for the player's business and for the others'. */
const STRENGTH = 0.95;
const OTHERS = 0.62;
/** Ticks between two looks at which ports there are. */
const LISTED_EVERY = 10;

interface Port {
  x: number;
  y: number;
}

export class SealPass {
  private readonly program: WebGLProgram;
  private readonly uniforms: (name: string) => WebGLUniformLocation | null;
  private readonly quad: AreaQuad;
  private calm = false;
  private me = 0;
  private ports = new Map<number, Port[]>();
  private listedAt = -Infinity;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly tileTex: WebGLTexture,
    private readonly terrainTex: WebGLTexture,
    private readonly mapW: number,
    private readonly board: InfluenceBoard,
  ) {
    this.program = createProgram(
      gl,
      landVertSrc,
      shaderSrc(sealFragSrc, { ...TILE_DEFINES }),
      "SealPass",
    );
    this.uniforms = uniformsOf(gl, this.program);
    this.quad = new AreaQuad(gl);
  }

  /** "Réduire les animations": the line is there at once. */
  setCalm(calm: boolean): void {
    this.calm = calm;
  }

  setLocalPlayer(smallID: number): void {
    this.me = smallID;
  }

  /** Looks again at which ports the countries under embargo have. */
  tick(units: ReadonlyMap<number, UnitState>, tick: number): void {
    const under = this.board.all.filter((s) => s.visual.kind === "embargo");
    if (under.length === 0) {
      this.ports.clear();
      this.listedAt = -Infinity;
      return;
    }
    if (tick >= this.listedAt && tick < this.listedAt + LISTED_EVERY) return;
    this.listedAt = tick;
    this.ports = new Map(under.map((s) => [s.visual.target, []]));
    for (const u of units.values()) {
      if (u.unitType !== UT_PORT || !u.isActive || u.underConstruction)
        continue;
      this.ports.get(u.ownerID)?.push({
        x: (u.pos % this.mapW) + 0.5,
        y: Math.floor(u.pos / this.mapW) + 0.5,
      });
    }
  }

  /** `now`: seconds of the game. `view`: what is on screen, tiles. */
  draw(camera: Float32Array, zoom: number, view: Area, now: number): void {
    const there = (GOES[1] - zoom) / (GOES[1] - GOES[0]);
    if (there <= 0) return;
    const { gl, uniforms: u } = this;
    let ready = false;
    for (const s of this.board.shown("embargo", now)) {
      const seal = sealAt(s, now, this.calm);
      if (seal === null) continue;
      const r = Math.min(FAR, seal.reach) + 2;
      const strength = isClose(s, this.me) ? STRENGTH : OTHERS;
      for (const { x, y } of this.ports.get(s.visual.target) ?? []) {
        const area = { minX: x - r, minY: y - r, maxX: x + r, maxY: y + r };
        if (!meets(area, view)) continue;
        if (!ready) {
          ready = true;
          this.begin(camera, zoom);
        }
        gl.uniform1ui(u("uTarget"), s.visual.target);
        gl.uniform2f(u("uPort"), x, y);
        gl.uniform2f(u("uReach"), seal.stays, seal.reach);
        gl.uniform1f(u("uLeft"), seal.left);
        gl.uniform1f(u("uAlpha"), strength * Math.min(1, there));
        this.quad.draw(u, area);
      }
    }
  }

  private begin(camera: Float32Array, zoom: number): void {
    const { gl, uniforms: u } = this;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(u("uCamera"), false, camera);
    gl.uniform1f(u("uPixel"), effectPixel(zoom));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
    gl.uniform1i(u("uTiles"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.terrainTex);
    gl.uniform1i(u("uTerrain"), 1);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.quad.dispose();
  }
}
