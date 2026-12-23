/**
 * SealPass — an embargo seen from afar: a small arc on the water closes each
 * port of the country. From closer the booms show instead, and nothing is
 * drawn.
 */

import { unitsOfType } from "../../frame/UnitStates";
import type { UnitState } from "../../types";
import { UT_PORT } from "../../types";
import { AreaQuad, meets } from "../influence/AreaQuad";
import { type Coast, type Mouth, mouthOf } from "../influence/boom";
import {
  type Area,
  type InfluenceBoard,
  isClose,
} from "../influence/InfluenceBoard";
import { sealAt, sealRadius } from "../influence/seal";
import { effectPixel } from "../utils/EffectPixel";
import { createProgram, uniformsOf } from "../utils/GlUtils";

import landVertSrc from "../shaders/influence/land.vert.glsl?raw";
import sealFragSrc from "../shaders/influence/seal.frag.glsl?raw";

/** It gives way to the booms between these zooms. */
const GOES = [2.2, 3] as const;
/** How strong it is, for the player's business and for the others'. */
const STRENGTH = 0.95;
const OTHERS = 0.75;
/** Ticks between two looks at which ports there are. */
const LISTED_EVERY = 10;

interface Port {
  x: number;
  y: number;
  mouth: Mouth;
}

export class SealPass {
  private readonly program: WebGLProgram;
  private readonly uniforms: (name: string) => WebGLUniformLocation | null;
  private readonly quad: AreaQuad;
  private calm = false;
  private me = 0;
  private ports = new Map<number, Port[]>();
  /** Found once for each tile a port stands on; null: none (a river). */
  private readonly mouths = new Map<number, Mouth | null>();
  private listedAt = -Infinity;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly terrainTex: WebGLTexture,
    private readonly mapW: number,
    private readonly coast: Coast,
    private readonly board: InfluenceBoard,
  ) {
    this.program = createProgram(gl, landVertSrc, sealFragSrc, "SealPass");
    this.uniforms = uniformsOf(gl, this.program);
    this.quad = new AreaQuad(gl);
  }

  /** "Réduire les animations": the arc is there at once. */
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
    for (const u of unitsOfType(units, UT_PORT)) {
      if (!u.isActive || u.underConstruction) continue;
      const ports = this.ports.get(u.ownerID);
      if (ports === undefined) continue;
      const x = (u.pos % this.mapW) + 0.5;
      const y = Math.floor(u.pos / this.mapW) + 0.5;
      let mouth = this.mouths.get(u.pos);
      if (mouth === undefined) {
        mouth = mouthOf(this.coast, x, y);
        this.mouths.set(u.pos, mouth);
      }
      if (mouth !== null) ports.push({ x, y, mouth });
    }
  }

  /** `now`: seconds of the game. `view`: what is on screen, tiles. */
  draw(camera: Float32Array, zoom: number, view: Area, now: number): void {
    const there = (GOES[1] - zoom) / (GOES[1] - GOES[0]);
    if (there <= 0) return;
    const { gl, uniforms: u } = this;
    let ready = false;
    for (const s of this.board.shown("embargo", now)) {
      const round = sealAt(s, now, this.calm);
      if (round <= 0) continue;
      const strength = isClose(s, this.me) ? STRENGTH : OTHERS;
      for (const { x, y, mouth } of this.ports.get(s.visual.target) ?? []) {
        const far = sealRadius(mouth);
        const r = far * 1.1 + 2;
        const area = { minX: x - r, minY: y - r, maxX: x + r, maxY: y + r };
        if (!meets(area, view)) continue;
        if (!ready) {
          ready = true;
          this.begin(camera, zoom);
        }
        gl.uniform2f(u("uPort"), x, y);
        gl.uniform3f(u("uArc"), mouth.middle, round, far);
        gl.uniform1f(u("uAlpha"), strength * Math.min(1, there));
        this.quad.draw(u, area);
      }
    }
  }

  private begin(camera: Float32Array, zoom: number): void {
    const { gl, uniforms: u } = this;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(u("uCamera"), false, camera);
    // Finer than the other effects: it is no larger than a token.
    gl.uniform1f(u("uPixel"), Math.max(1, effectPixel(zoom) / 2));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.terrainTex);
    gl.uniform1i(u("uTerrain"), 0);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.quad.dispose();
  }
}
