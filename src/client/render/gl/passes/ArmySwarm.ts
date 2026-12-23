/**
 * ArmySwarm — SovNation living army, up close: every army in view as a crowd,
 * one dark pixel a soldier, that lives on the graphics card.
 *
 * ArmyPlaces is the truth: a cell always shows as many soldiers as its troops
 * call for, standing and walking, and a soldier stands for as many troops in
 * every country. What happens between two cells and two steps is played here:
 * when troops set off, the soldiers that stood there are the ones that go;
 * they walk at their own pace, fall in behind each other, part before a
 * mountain or a gulf and meet again behind it, and stand where they arrive.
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
import type { ArmyInk } from "./ArmyInk";
import { type ArmyPlaces, COVER, COVER_BEND, FASTEST } from "./ArmyPlaces";

import censusVertSrc from "../shaders/army-swarm/census.vert.glsl?raw";
import clashFragSrc from "../shaders/army-swarm/clash.frag.glsl?raw";
import clashSrc from "../shaders/army-swarm/clash.glsl?raw";
import clashVertSrc from "../shaders/army-swarm/clash.vert.glsl?raw";
import crowdVertSrc from "../shaders/army-swarm/crowd.vert.glsl?raw";
import groundFragSrc from "../shaders/army-swarm/ground.frag.glsl?raw";
import layFragSrc from "../shaders/army-swarm/lay.frag.glsl?raw";
import pointFragSrc from "../shaders/army-swarm/point.frag.glsl?raw";
import quadVertSrc from "../shaders/army-swarm/quad.vert.glsl?raw";
import shareFragSrc from "../shaders/army-swarm/share.frag.glsl?raw";
import soldierSrc from "../shaders/army-swarm/soldier.glsl?raw";
import standingSrc from "../shaders/army-swarm/standing.glsl?raw";
import walkFragSrc from "../shaders/army-swarm/walk.frag.glsl?raw";
import windowSrc from "../shaders/army-swarm/window.glsl?raw";
import coverSrc from "../shaders/army-tint/army-cover.glsl?raw";
import inkSrc from "../shaders/army-tint/army-ink.glsl?raw";
import tintVertSrc from "../shaders/army-tint/army-tint.vert.glsl?raw";

/** Side of the square of soldiers kept: so many times itself in all. */
const SIDE = 256;
/** A soldier is at least this wide on screen (CSS px). */
const MAN_PX = 1.6;
/** Room kept around the view, in pixels of the map. */
const MARGIN = 40;
/** Ticks of a step, at least. */
const STEP = 0.32;
/** Steps it takes them to be in place when the view changes. */
const SETTLE = 5;
/** Floats a clash takes: place, way, heat, edge. */
const CLASH = 6;
const CLASHES_MOST = 64;
/** Side of the picture of the shapes a resting army takes. */
const DRIFT = 64;

/** How much a soldier, and the ground in the thick of them, cover the land. */
export const INK = { SOLDIER: 0.9, GROUND: 0.85 };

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
  private readonly census: Program;
  private readonly clash: Program;
  private readonly ground: Program;
  private readonly walk: Program;
  private readonly crowd: Program;
  private readonly lay: Program;
  private readonly shares: Program;
  private readonly empty: WebGLVertexArrayObject;

  private soldiers: [Texture2, Texture2];
  private readonly standingTex: Texture2;
  private readonly walkingTex: Texture2;
  private sent = -1;
  private readonly censusTex: Texture2;
  private readonly sharesTex: Texture2;
  private sharedAt = "";
  private readonly clashTex: Texture2;
  private readonly clashVao: WebGLVertexArrayObject;
  private readonly clashBuf: WebGLBuffer;
  private clashesSent = -1;
  private readonly driftTex: WebGLTexture;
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
  private estimatedAt = "";

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly tileTex: WebGLTexture,
    private readonly terrainTex: WebGLTexture,
    private readonly mapW: number,
    private readonly mapH: number,
    private readonly places: ArmyPlaces,
    private readonly ink: ArmyInk,
  ) {
    const put = (src: string) =>
      src
        .replace("//#window", () => windowSrc)
        .replace("//#soldier", () => soldierSrc)
        .replace("//#clash", () => clashSrc)
        .replace("//#standing", () => standingSrc)
        .replace("//#cover", () => coverSrc)
        .replace("//#ink", () => inkSrc);
    const constants = {
      OWNER_MASK: TILE_DEFINES.OWNER_MASK,
      FASTEST,
      COVER,
      COVER_BEND,
      ...INK,
      DUST: 0.12,
    };
    const make = (vert: string, frag: string, name: string): Program => {
      const program = createProgram(
        gl,
        shaderSrc(put(vert), constants),
        shaderSrc(put(frag), constants),
        `ArmySwarm.${name}`,
      );
      return { program, u: uniformsOf(gl, program) };
    };
    this.census = make(censusVertSrc, pointFragSrc, "census");
    this.clash = make(clashVertSrc, clashFragSrc, "clash");
    this.ground = make(quadVertSrc, groundFragSrc, "ground");
    this.walk = make(quadVertSrc, walkFragSrc, "walk");
    this.crowd = make(crowdVertSrc, pointFragSrc, "crowd");
    this.lay = make(tintVertSrc, layFragSrc, "lay");
    this.shares = make(quadVertSrc, shareFragSrc, "shares");
    this.empty = gl.createVertexArray()!;

    const nobody = new Uint32Array(SIDE * SIDE * 4);
    this.soldiers = [
      this.target(SIDE, SIDE, gl.RGBA32UI, gl.RGBA_INTEGER, nobody),
      this.target(SIDE, SIDE, gl.RGBA32UI, gl.RGBA_INTEGER, nobody),
    ];
    const { cw, ch } = places;
    this.standingTex = this.target(cw, ch, gl.RGBA16UI, gl.RGBA_INTEGER);
    this.walkingTex = this.target(cw, ch, gl.RGBA16UI, gl.RGBA_INTEGER);
    this.censusTex = this.target(cw, ch, gl.RGBA8, gl.RGBA);
    this.clashTex = this.target(cw, ch, gl.RGBA8, gl.RGBA);
    this.sharesTex = this.target(cw, ch, gl.RGBA8, gl.RGBA);

    this.driftTex = createTexture2D(gl, {
      width: DRIFT,
      height: DRIFT,
      internalFormat: gl.RG8,
      format: gl.RG,
      type: gl.UNSIGNED_BYTE,
      data: drift(),
      filter: gl.LINEAR,
      wrap: gl.REPEAT,
    });

    this.clashVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.clashVao);
    this.clashBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.clashBuf);
    gl.bufferData(gl.ARRAY_BUFFER, CLASHES_MOST * CLASH * 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, CLASH * 4, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, CLASH * 4, 8);
    gl.bindVertexArray(null);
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
        : internalFormat === gl.RGBA16UI
          ? gl.UNSIGNED_SHORT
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
   * px a tile; `lands` changes when any land changes hands.
   */
  prepare(view: View, zoom: number, lands: number, nowMs: number): void {
    const { places } = this;
    const clock = places.clock(nowMs);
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
    this.estimate();
    const { gl } = this;
    gl.disable(gl.BLEND);
    this.send();
    gl.bindVertexArray(this.empty);
    this.shareOut(lands);
    this.paintGround(ticks, places.alpha(nowMs));
    // A view just come to: they get in place at once.
    for (let k = changed ? SETTLE : 1; k > 0; k--) {
      this.count();
      this.step(ticks, changed, places.alpha(nowMs));
      this.stand();
      ticks = 0;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** What changed in the truth goes to the graphics card. */
  private send(): void {
    const { gl, places } = this;
    const { cw, ch } = places;
    if (this.sent !== places.version) {
      this.sent = places.version;
      gl.activeTexture(gl.TEXTURE0);
      for (const [t, data] of [
        [this.standingTex, places.standing],
        [this.walkingTex, places.walking],
      ] as const) {
        gl.bindTexture(gl.TEXTURE_2D, t.tex);
        gl.texSubImage2D(
          gl.TEXTURE_2D,
          0,
          0,
          0,
          cw,
          ch,
          gl.RGBA_INTEGER,
          gl.UNSIGNED_SHORT,
          data,
        );
      }
    }
    if (this.clashesSent === places.clashVersion) return;
    this.clashesSent = places.clashVersion;
    const list = places.clashes.slice(0, CLASHES_MOST);
    const data = new Float32Array(list.length * CLASH);
    list.forEach((c, i) => {
      const long = Math.hypot(c.dx, c.dy) || 1;
      const { cell } = places;
      data.set(
        [c.x / cell, c.y / cell, c.dx / long, c.dy / long, c.heat, c.edge],
        i * CLASH,
      );
    });
    const u = this.use(this.clash);
    gl.uniform2f(u("uCells"), cw, ch);
    this.onto(this.clashTex, cw, ch);
    gl.clearColor(0.5, 0.5, 0, 0.5);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (list.length === 0) return;
    gl.bindVertexArray(this.clashVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.clashBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    gl.drawArrays(gl.POINTS, 0, list.length);
  }

  /** Works out again how much of each cell in view is whose. */
  private shareOut(lands: number): void {
    const { gl, places, window: w } = this;
    const at = [lands, places.version, w.x0, w.y0, w.x1, w.y1].join();
    if (at === this.sharedAt) return;
    this.sharedAt = at;
    const u = this.use(this.shares);
    this.bind(u, "uTiles", 0, this.tileTex);
    this.bind(u, "uStanding", 1, this.standingTex.tex);
    gl.uniform1f(u("uCell"), places.cell);
    this.onto(this.sharesTex, places.cw, places.ch);
    const x = Math.floor(w.x0 / places.cell);
    const y = Math.floor(w.y0 / places.cell);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(
      x,
      y,
      Math.ceil(w.x1 / places.cell) - x,
      Math.ceil(w.y1 / places.cell) - y,
    );
    this.quad();
    gl.disable(gl.SCISSOR_TEST);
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

  /** About how many soldiers are called for, against those there are. */
  private estimate(): void {
    const { window: w, block, places } = this;
    const { cell, cw, ch } = places;
    const at = [w.x0, w.y0, w.x1, w.y1, block, places.version].join();
    if (at === this.estimatedAt) return;
    this.estimatedAt = at;
    const x0 = Math.floor(w.x0 / cell);
    const y0 = Math.floor(w.y0 / cell);
    const across = Math.min(cw, Math.ceil(w.x1 / cell)) - x0;
    const down = Math.min(ch, Math.ceil(w.y1 / cell)) - y0;
    const due = places.amount(x0, y0, across, down) * (cell / block) ** 2;
    const all = SIDE * SIDE;
    this.share = Math.min(1, (0.85 * all) / Math.max(1, due));
    this.tries = (all - due * this.share) / Math.max(1, across * down);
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

  private setWindow(u: Uniforms): void {
    const { gl, window: w, round } = this;
    gl.uniform1f(u("uBlock"), this.block);
    gl.uniform2i(u("uRound"), round.w - 1, round.h - 1);
    gl.uniform4f(u("uWindow"), w.x0, w.y0, w.x1, w.y1);
    gl.uniform1f(u("uCell"), this.places.cell);
  }

  private paintGround(ticks: number, alpha: number): void {
    const { gl } = this;
    const u = this.use(this.ground);
    this.setWindow(u);
    this.bind(u, "uTiles", 0, this.tileTex);
    this.bind(u, "uGround", 1, this.grounds![0].tex);
    this.bind(u, "uCrowd", 2, this.crowdTex!.tex);
    this.bind(u, "uTerrain", 3, this.terrainTex);
    this.bind(u, "uStanding", 4, this.standingTex.tex);
    gl.uniform1f(u("uAlpha"), alpha);
    gl.uniform1f(u("uFade"), Math.exp(-ticks * 0.16));
    this.onto(this.grounds![1], this.round.w, this.round.h);
    this.quad();
    this.grounds = [this.grounds![1], this.grounds![0]];
  }

  private count(): void {
    const { gl, places } = this;
    const c = this.use(this.census);
    this.bind(c, "uSoldiers", 0, this.soldiers[0].tex);
    this.bind(c, "uStanding", 1, this.standingTex.tex);
    gl.uniform1f(c("uCell"), places.cell);
    this.onto(this.censusTex, places.cw, places.ch);
    this.addUp();
  }

  /** One point a soldier, added up on what is bound. */
  private addUp(): void {
    const { gl } = this;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArrays(gl.POINTS, 0, SIDE * SIDE);
    gl.disable(gl.BLEND);
  }

  private step(ticks: number, atOnce: boolean, alpha: number): void {
    const { gl } = this;
    const u = this.use(this.walk);
    this.bind(u, "uSoldiers", 0, this.soldiers[0].tex);
    this.bind(u, "uTiles", 1, this.tileTex);
    this.bind(u, "uStanding", 2, this.standingTex.tex);
    this.bind(u, "uWalking", 3, this.walkingTex.tex);
    this.bind(u, "uCensus", 4, this.censusTex.tex);
    this.bind(u, "uClashes", 5, this.clashTex.tex);
    this.bind(u, "uGround", 6, this.grounds![0].tex);
    this.bind(u, "uCrowd", 7, this.crowdTex!.tex);
    this.bind(u, "uDrift", 8, this.driftTex);
    this.bind(u, "uShares", 9, this.sharesTex.tex);
    this.setWindow(u);
    gl.uniform1f(u("uAlpha"), alpha);
    gl.uniform1f(u("uTicks"), ticks);
    gl.uniform1f(u("uNow"), this.clock % 36000);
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
    this.bind(u, "uTiles", 1, this.tileTex);
    this.bind(u, "uClashes", 2, this.clashTex.tex);
    gl.uniform1f(u("uNow"), this.clock % 36000);
    this.setWindow(u);
    this.onto(this.crowdTex!, this.round.w, this.round.h);
    this.addUp();
  }

  /**
   * Lays them on what is bound. `quad`: the map's, on attribute 0; `mine`: my
   * smallID; `focus` (0..1): how much my army lights up.
   */
  draw(
    cameraMatrix: Float32Array,
    quad: WebGLVertexArrayObject,
    mine: number,
    focus: number,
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
    this.bind(u, "uInk", 3, this.ink.tex);
    gl.uniform1f(u("uShare"), this.share);
    gl.uniform1ui(u("uMine"), mine);
    gl.uniform1f(u("uFocus"), focus);
    gl.bindVertexArray(quad);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  dispose(): void {
    const { gl } = this;
    this.dropGround();
    for (const t of [
      ...this.soldiers,
      this.standingTex,
      this.walkingTex,
      this.censusTex,
      this.clashTex,
      this.sharesTex,
    ]) {
      this.free(t);
    }
    for (const p of [
      this.census,
      this.clash,
      this.ground,
      this.walk,
      this.crowd,
      this.lay,
      this.shares,
    ]) {
      gl.deleteProgram(p.program);
    }
    gl.deleteTexture(this.driftTex);
    gl.deleteVertexArray(this.empty);
    gl.deleteVertexArray(this.clashVao);
    gl.deleteBuffer(this.clashBuf);
  }
}

function pow2(n: number): number {
  let p = 64;
  while (p < n) p *= 2;
  return p;
}

/**
 * Hills and hollows that repeat without a seam, two pictures of them: slid
 * over each other they make shapes that part, meet and change. As much of
 * each height as of any other.
 */
function drift(): Uint8Array {
  const n = DRIFT * DRIFT;
  const out = new Uint8Array(n * 2);
  let seed = 20261223;
  const dice = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (const channel of [0, 1]) {
    const high = new Float32Array(n);
    for (const [step, much] of [
      [8, 1],
      [4, 0.45],
    ]) {
      const side = DRIFT / step;
      const knots = Float32Array.from({ length: side * side }, dice);
      const knot = (x: number, y: number) =>
        knots[(y % side) * side + (x % side)];
      for (let y = 0; y < DRIFT; y++) {
        for (let x = 0; x < DRIFT; x++) {
          const i = Math.floor(x / step);
          const j = Math.floor(y / step);
          const u = ease(x / step - i);
          const v = ease(y / step - j);
          const top = knot(i, j) * (1 - u) + knot(i + 1, j) * u;
          const low = knot(i, j + 1) * (1 - u) + knot(i + 1, j + 1) * u;
          high[y * DRIFT + x] += much * (top * (1 - v) + low * v);
        }
      }
    }
    const order = Array.from(high.keys()).sort((a, b) => high[a] - high[b]);
    order.forEach((k, rank) => (out[k * 2 + channel] = (rank * 256) / n));
  }
  return out;
}

function ease(t: number): number {
  return t * t * (3 - 2 * t);
}
