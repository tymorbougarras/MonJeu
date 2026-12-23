/**
 * ArmySwarm — SovNation living army, up close: every army in view as a crowd,
 * one dark pixel a soldier, that lives on the graphics card.
 *
 * The engine only tells how many troops stand in each cell of 8 tiles, and
 * that stays the truth: a cell always shows as many soldiers as its troops
 * call for. What happens between two cells and two steps is played here. From
 * what each cell gained and lost comes the way the army goes (flow.frag); the
 * soldiers walk it at their own pace, fall in behind each other, part before
 * a mountain or a gulf and meet again behind it; at rest they mill about.
 *
 * All is in game ticks: a paused game stands still. A step costs the same
 * however large the screen, and there are some thirty a second at most.
 */

import {
  createProgram,
  createTexture2D,
  shaderSrc,
  uniformsOf,
} from "../utils/GlUtils";
import { TILE_DEFINES } from "../utils/TileCodec";
import type { ArmyTintState } from "./ArmyTint";

import censusVertSrc from "../shaders/army-swarm/census.vert.glsl?raw";
import crowdVertSrc from "../shaders/army-swarm/crowd.vert.glsl?raw";
import flowFragSrc from "../shaders/army-swarm/flow.frag.glsl?raw";
import groundFragSrc from "../shaders/army-swarm/ground.frag.glsl?raw";
import layFragSrc from "../shaders/army-swarm/lay.frag.glsl?raw";
import pointFragSrc from "../shaders/army-swarm/point.frag.glsl?raw";
import quadVertSrc from "../shaders/army-swarm/quad.vert.glsl?raw";
import rollsFragSrc from "../shaders/army-swarm/rolls.frag.glsl?raw";
import soldierSrc from "../shaders/army-swarm/soldier.glsl?raw";
import walkFragSrc from "../shaders/army-swarm/walk.frag.glsl?raw";
import waysFragSrc from "../shaders/army-swarm/ways.frag.glsl?raw";
import windowSrc from "../shaders/army-swarm/window.glsl?raw";
import shadeSrc from "../shaders/army-tint/army-shade.glsl?raw";
import tintVertSrc from "../shaders/army-tint/army-tint.vert.glsl?raw";

/** Side of the square of soldiers kept: so many times itself in all. */
const SIDE = 256;
/** A soldier is at least this wide on screen (CSS px). */
const MAN_PX = 1.6;
/** Room kept around the view, in pixels of the map. */
const MARGIN = 40;
/** Ticks of a step, at least. */
const STEP = 0.32;
/** Looks at the way the armies go, a step. */
const SOLVES = 3;
/** The share of the ground a packed army covers. */
const FULL = 0.72;

interface Texture2 {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
}

type Uniforms = (name: string) => WebGLUniformLocation | null;

interface Program {
  program: WebGLProgram;
  u: Uniforms;
}

export interface View {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Side of a soldier, in tiles: half a tile, doubled until it shows. */
export function manSide(zoom: number): number {
  let side = 0.5;
  while (side * zoom < MAN_PX && side < 64) side *= 2;
  return side;
}

export class ArmySwarm {
  private readonly flow: Program;
  private readonly ways: Program;
  private readonly census: Program;
  private readonly rolls: Program;
  private readonly ground: Program;
  private readonly walk: Program;
  private readonly crowd: Program;
  private readonly lay: Program;
  private readonly empty: WebGLVertexArrayObject;

  private soldiers: [Texture2, Texture2];
  private pushes: [Texture2, Texture2];
  private readonly waysTex: Texture2;
  private readonly censusTex: Texture2;
  private readonly rollsTex: Texture2;
  /** The ground in view, once there is one. */
  private grounds: [Texture2, Texture2] | null = null;
  private crowdTex: Texture2 | null = null;
  private round = { w: 0, h: 0 };

  private block = 0;
  private window = { x0: 0, y0: 0, x1: 0, y1: 0 };
  private clock = -1;
  private turn = 0;
  private share = 1;
  private tries = 1;
  private demandAt = -1;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly tileTex: WebGLTexture,
    private readonly terrainTex: WebGLTexture,
    private readonly mapW: number,
    private readonly mapH: number,
    private readonly cw: number,
    private readonly ch: number,
    private readonly cell: number,
  ) {
    const put = (src: string) =>
      src
        .replace("//#window", () => windowSrc)
        .replace("//#soldier", () => soldierSrc)
        .replace("//#shade", () => shadeSrc);
    const make = (vert: string, frag: string, name: string): Program => {
      const program = createProgram(
        gl,
        put(vert),
        shaderSrc(put(frag), {
          OWNER_MASK: TILE_DEFINES.OWNER_MASK,
          FULL,
          DARK: 0.45,
          MOST: 0.58,
          MASS: 0.16,
        }),
        `ArmySwarm.${name}`,
      );
      return { program, u: uniformsOf(gl, program) };
    };
    this.flow = make(quadVertSrc, flowFragSrc, "flow");
    this.ways = make(quadVertSrc, waysFragSrc, "ways");
    this.census = make(censusVertSrc, pointFragSrc, "census");
    this.rolls = make(quadVertSrc, rollsFragSrc, "rolls");
    this.ground = make(quadVertSrc, groundFragSrc, "ground");
    this.walk = make(quadVertSrc, walkFragSrc, "walk");
    this.crowd = make(crowdVertSrc, pointFragSrc, "crowd");
    this.lay = make(tintVertSrc, layFragSrc, "lay");
    this.empty = gl.createVertexArray()!;

    const nobody = new Uint32Array(SIDE * SIDE * 4);
    this.soldiers = [
      this.target(SIDE, SIDE, gl.RGBA32UI, gl.RGBA_INTEGER, nobody),
      this.target(SIDE, SIDE, gl.RGBA32UI, gl.RGBA_INTEGER, nobody),
    ];
    const still = new Uint32Array(cw * ch * 2);
    this.pushes = [
      this.target(cw, ch, gl.RG32UI, gl.RG_INTEGER, still),
      this.target(cw, ch, gl.RG32UI, gl.RG_INTEGER, still),
    ];
    this.waysTex = this.target(cw, ch, gl.RGBA16I, gl.RGBA_INTEGER);
    this.censusTex = this.target(cw, ch, gl.RGBA8, gl.RGBA);
    this.rollsTex = this.target(cw, ch, gl.RGBA8, gl.RGBA);
  }

  private target(
    width: number,
    height: number,
    internalFormat: number,
    format: number,
    data: ArrayBufferView | null = null,
  ): Texture2 {
    const { gl } = this;
    const type =
      internalFormat === gl.RGBA8
        ? gl.UNSIGNED_BYTE
        : internalFormat === gl.RGBA16I
          ? gl.SHORT
          : gl.UNSIGNED_INT;
    const tex = createTexture2D(gl, {
      width,
      height,
      internalFormat,
      format,
      type,
      data,
    });
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo };
  }

  private free(t: Texture2): void {
    this.gl.deleteFramebuffer(t.fbo);
    this.gl.deleteTexture(t.tex);
  }

  /**
   * Walks everyone on to now, before anything is drawn on screen. `zoom`: CSS
   * px a tile; `fieldTex`: the state's texels.
   */
  prepare(
    s: ArmyTintState,
    fieldTex: WebGLTexture,
    view: View,
    zoom: number,
    nowMs: number,
  ): void {
    const clock = s.clock(nowMs);
    const block = manSide(zoom);
    const changed = !this.covers(view, block);
    let ticks = clock - this.clock;
    if (this.clock < 0 || ticks < 0 || ticks > 30) {
      ticks = 0;
      this.clock = clock;
    }
    if (!changed && ticks < STEP) return;
    this.clock = clock;
    ticks = Math.min(ticks, 3);
    this.frame(view, block);
    this.estimate(s);
    const { gl } = this;
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.empty);
    if (ticks > 0) this.lead(fieldTex, s);
    this.paintGround(s, fieldTex, nowMs, ticks);
    this.count(fieldTex);
    this.step(s, fieldTex, ticks, changed);
    this.stand();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** Whether the ground that is ready is all there is to see. */
  private covers(view: View, block: number): boolean {
    const w = this.window;
    return (
      block === this.block &&
      view.minX >= w.x0 &&
      view.minY >= w.y0 &&
      view.maxX <= w.x1 &&
      view.maxY <= w.y1
    );
  }

  /** Has the ground of the view, and some around it, ready to be painted. */
  private frame(view: View, block: number): void {
    const { mapW, mapH } = this;
    const at = {
      x0: Math.max(0, Math.floor(view.minX / block - MARGIN) * block),
      y0: Math.max(0, Math.floor(view.minY / block - MARGIN) * block),
      x1: Math.min(mapW, Math.ceil(view.maxX / block + MARGIN) * block),
      y1: Math.min(mapH, Math.ceil(view.maxY / block + MARGIN) * block),
    };
    this.window = at;
    this.block = block;
    const need = {
      w: pow2((at.x1 - at.x0) / block),
      h: pow2((at.y1 - at.y0) / block),
    };
    if (need.w > this.round.w || need.h > this.round.h) {
      const { gl } = this;
      const w = Math.max(need.w, this.round.w);
      const h = Math.max(need.h, this.round.h);
      this.dropGround();
      this.round = { w, h };
      this.grounds = [
        this.target(w, h, gl.RGBA8, gl.RGBA),
        this.target(w, h, gl.RGBA8, gl.RGBA),
      ];
      this.crowdTex = this.target(w, h, gl.RGBA8, gl.RGBA);
    }
  }

  private dropGround(): void {
    for (const t of this.grounds ?? []) this.free(t);
    if (this.crowdTex !== null) this.free(this.crowdTex);
    this.grounds = this.crowdTex = null;
  }

  /** The cells in view, and one more all round. */
  private cells() {
    const { window: w, cell, cw, ch } = this;
    const x0 = Math.max(0, Math.floor(w.x0 / cell) - 1);
    const y0 = Math.max(0, Math.floor(w.y0 / cell) - 1);
    return {
      x0,
      y0,
      w: Math.min(cw, Math.ceil(w.x1 / cell) + 1) - x0,
      h: Math.min(ch, Math.ceil(w.y1 / cell) + 1) - y0,
    };
  }

  /** About how many soldiers are called for, against those there are. */
  private estimate(s: ArmyTintState): void {
    const c = this.cells();
    const at = c.x0 + c.y0 * 4096 + this.block * 1e8 + s.version * 1e9;
    if (at === this.demandAt) return;
    this.demandAt = at;
    const each = (this.cell / this.block) ** 2 * FULL;
    const due = s.thickness(c.x0, c.y0, c.w, c.h) * each;
    const all = SIDE * SIDE;
    this.share = Math.min(1, (0.85 * all) / Math.max(1, due));
    this.tries = (all - due * this.share) / Math.max(1, c.w * c.h);
  }

  private use(p: Program): Uniforms {
    this.gl.useProgram(p.program);
    return p.u;
  }

  private bind(u: Uniforms, name: string, unit: number, tex: WebGLTexture) {
    const { gl } = this;
    gl.uniform1i(u(name), unit);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  private onto(t: Texture2, w: number, h: number): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.viewport(0, 0, w, h);
  }

  private quad(): void {
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }

  /** Runs `draw` over the cells in view alone. */
  private overCells(t: Texture2, draw: () => void): void {
    const { gl } = this;
    const c = this.cells();
    this.onto(t, this.cw, this.ch);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(c.x0, c.y0, c.w, c.h);
    draw();
    gl.disable(gl.SCISSOR_TEST);
  }

  private setWindow(u: Uniforms): void {
    const { gl, window: w, round } = this;
    gl.uniform1f(u("uBlock"), this.block);
    gl.uniform2i(u("uRound"), round.w - 1, round.h - 1);
    gl.uniform4f(u("uWindow"), w.x0, w.y0, w.x1, w.y1);
    gl.uniform1f(u("uCell"), this.cell);
  }

  /** Where the armies go. */
  private lead(fieldTex: WebGLTexture, s: ArmyTintState): void {
    const { gl } = this;
    void s;
    const f = this.use(this.flow);
    this.bind(f, "uField", 0, fieldTex);
    for (let i = 0; i < SOLVES; i++) {
      this.bind(f, "uPush", 1, this.pushes[0].tex);
      this.overCells(this.pushes[1], () => this.quad());
      this.pushes = [this.pushes[1], this.pushes[0]];
    }
    const w = this.use(this.ways);
    this.bind(w, "uField", 0, fieldTex);
    this.bind(w, "uPush", 1, this.pushes[0].tex);
    this.overCells(this.waysTex, () => this.quad());
    void gl;
  }

  private setShade(
    u: Uniforms,
    s: ArmyTintState,
    fieldTex: WebGLTexture,
    nowMs: number,
  ): void {
    const { gl } = this;
    this.bind(u, "uTiles", 0, this.tileTex);
    this.bind(u, "uField", 1, fieldTex);
    gl.uniform1f(u("uAlpha"), s.alpha(nowMs));
    gl.uniform1f(u("uMineAlpha"), s.mineAlpha(nowMs));
    gl.uniform1ui(u("uMine"), s.mine);
  }

  private paintGround(
    s: ArmyTintState,
    fieldTex: WebGLTexture,
    nowMs: number,
    ticks: number,
  ): void {
    const { gl } = this;
    const u = this.use(this.ground);
    this.setShade(u, s, fieldTex, nowMs);
    this.setWindow(u);
    this.bind(u, "uGround", 2, this.grounds![0].tex);
    this.bind(u, "uCrowd", 3, this.crowdTex!.tex);
    this.bind(u, "uTerrain", 4, this.terrainTex);
    gl.uniform1f(u("uFade"), Math.exp(-ticks * 0.22));
    this.onto(this.grounds![1], this.round.w, this.round.h);
    this.quad();
    this.grounds = [this.grounds![1], this.grounds![0]];
  }

  private count(fieldTex: WebGLTexture): void {
    const { gl } = this;
    const c = this.use(this.census);
    this.bind(c, "uSoldiers", 0, this.soldiers[0].tex);
    this.bind(c, "uField", 1, fieldTex);
    gl.uniform1f(c("uCell"), this.cell);
    this.onto(this.censusTex, this.cw, this.ch);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArrays(gl.POINTS, 0, SIDE * SIDE);
    gl.disable(gl.BLEND);

    const r = this.use(this.rolls);
    this.bind(r, "uField", 0, fieldTex);
    this.bind(r, "uGround", 1, this.grounds![0].tex);
    this.setWindow(r);
    this.overCells(this.rollsTex, () => this.quad());
  }

  private step(
    s: ArmyTintState,
    fieldTex: WebGLTexture,
    ticks: number,
    atOnce: boolean,
  ): void {
    const { gl } = this;
    const u = this.use(this.walk);
    this.bind(u, "uSoldiers", 0, this.soldiers[0].tex);
    this.bind(u, "uTiles", 1, this.tileTex);
    this.bind(u, "uField", 2, fieldTex);
    this.bind(u, "uWays", 3, this.waysTex.tex);
    this.bind(u, "uCensus", 4, this.censusTex.tex);
    this.bind(u, "uRolls", 5, this.rollsTex.tex);
    this.bind(u, "uGround", 6, this.grounds![0].tex);
    this.bind(u, "uCrowd", 7, this.crowdTex!.tex);
    this.setWindow(u);
    gl.uniform1f(u("uTicks"), ticks);
    gl.uniform1f(u("uNow"), this.clock % 36000);
    gl.uniform1f(u("uStepTicks"), s.stepLength);
    gl.uniform1ui(u("uTurn"), this.turn++);
    gl.uniform1f(u("uShare"), this.share);
    gl.uniform1f(u("uTries"), this.tries);
    gl.uniform1i(u("uAtOnce"), atOnce ? 1 : 0);
    this.onto(this.soldiers[1], SIDE, SIDE);
    this.quad();
    this.soldiers = [this.soldiers[1], this.soldiers[0]];
  }

  /** Puts everyone on their pixel. */
  private stand(): void {
    const { gl } = this;
    const u = this.use(this.crowd);
    this.bind(u, "uSoldiers", 0, this.soldiers[0].tex);
    this.setWindow(u);
    this.onto(this.crowdTex!, this.round.w, this.round.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArrays(gl.POINTS, 0, SIDE * SIDE);
    gl.disable(gl.BLEND);
  }

  /** Lays them on what is bound. `quad`: the map's, on attribute 0. */
  draw(
    cameraMatrix: Float32Array,
    s: ArmyTintState,
    nowMs: number,
    quad: WebGLVertexArrayObject,
  ): void {
    if (this.grounds === null) return;
    const { gl } = this;
    const u = this.use(this.lay);
    gl.uniformMatrix3fv(u("uCamera"), false, cameraMatrix);
    gl.uniform2f(u("uMapSize"), this.mapW, this.mapH);
    this.setWindow(u);
    this.bind(u, "uTiles", 0, this.tileTex);
    this.bind(u, "uGround", 1, this.grounds[0].tex);
    this.bind(u, "uCrowd", 2, this.crowdTex!.tex);
    gl.uniform1ui(u("uMine"), s.mine);
    gl.uniform1f(u("uFocus"), s.focus(nowMs));
    gl.bindVertexArray(quad);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  dispose(): void {
    const { gl } = this;
    this.dropGround();
    for (const t of [
      ...this.soldiers,
      ...this.pushes,
      this.waysTex,
      this.censusTex,
      this.rollsTex,
    ]) {
      this.free(t);
    }
    for (const p of [
      this.flow,
      this.ways,
      this.census,
      this.rolls,
      this.ground,
      this.walk,
      this.crowd,
      this.lay,
    ]) {
      gl.deleteProgram(p.program);
    }
    gl.deleteVertexArray(this.empty);
  }
}

function pow2(n: number): number {
  let p = 64;
  while (p < n) p *= 2;
  return p;
}
