/**
 * ArmyTintPass — SovNation living army: each country's troops, where they
 * are and as many as they are (ArmyPlaces, the engine's ArmyField), in its
 * own hue, never black (ArmyInk). Up close every soldier is seen (ArmySwarm);
 * from afar, the body they make, painted once for each tile, not for each
 * pixel of the screen (KeptPicture).
 */

import {
  SHADE_DOUBLINGS,
  SHADE_FROM,
} from "@sovnation/engine-lib/game/ArmyShade";
import { renderDpr, renderScale } from "../utils/Dpr";
import {
  createProgram,
  createTexture2D,
  shaderSrc,
  uniformsOf,
} from "../utils/GlUtils";
import { KeptPicture, type Sight } from "../utils/KeptPicture";
import { TILE_DEFINES } from "../utils/TileCodec";
import { armyDrift } from "./ArmyDrift";
import { ArmyInk, INK } from "./ArmyInk";
import { type ArmyPlaces, COVER, COVER_BEND } from "./ArmyPlaces";
import { ArmySwarm, type View } from "./ArmySwarm";
import { type ArmyTintState, IMPACT_MAX } from "./ArmyTint";

import standingSrc from "../shaders/army-swarm/standing.glsl?raw";
import bodySrc from "../shaders/army-tint/army-body.glsl?raw";
import dustSrc from "../shaders/army-tint/army-dust.glsl?raw";
import inkSrc from "../shaders/army-tint/army-ink.glsl?raw";
import shadeSrc from "../shaders/army-tint/army-shade.glsl?raw";
import fragSrc from "../shaders/army-tint/army-tint.frag.glsl?raw";
import vertSrc from "../shaders/army-tint/army-tint.vert.glsl?raw";

/** The shade follows the troops and the land that often, thirty times a second. */
const STEP_MS = 33;
/** Closer than this (CSS px a tile), the army is seen as its soldiers. */
const SOLDIERS_FROM = 0.95;
/** The smallest a pixel of dust gets on screen (px). */
const SPECK_PX = 3;
/** A landing's ring runs at least this far on screen (px). */
const RING_PX = 36;

/** What the graphics card has of ArmyPlaces: its two grids, cell by cell. */
export interface ArmyGrids {
  readonly standing: WebGLTexture;
  readonly walking: WebGLTexture;
}

export class ArmyTintPass {
  private readonly program: WebGLProgram;
  private readonly u: (name: string) => WebGLUniformLocation | null;
  private readonly vao: WebGLVertexArrayObject;
  private readonly quad: WebGLBuffer;
  private readonly kept: KeptPicture;
  private readonly ink: ArmyInk;
  private readonly drift: WebGLTexture;
  private state: ArmyTintState | null = null;
  private grids: ArmyGrids | null = null;
  private uploaded = -1;
  private swarm: ArmySwarm | null | undefined;
  private near = false;
  /** Changes when any land changes hands. */
  private lands = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly tileTex: WebGLTexture,
    private readonly mapW: number,
    private readonly mapH: number,
    private readonly terrainTex: WebGLTexture,
    palette: Float32Array,
  ) {
    this.ink = new ArmyInk(gl, palette);
    this.drift = armyDrift(gl);
    const src = fragSrc
      .replace("//#shade", () => shadeSrc)
      .replace("//#standing", () => standingSrc)
      .replace("//#body", () => bodySrc)
      .replace("//#ink", () => inkSrc)
      .replace("//#dust", () => dustSrc);
    this.program = createProgram(
      gl,
      vertSrc,
      shaderSrc(src, {
        OWNER_MASK: TILE_DEFINES.OWNER_MASK,
        RINGS: IMPACT_MAX,
        COVER,
        COVER_BEND,
        SHADE_FROM,
        SHADE_DOUBLINGS,
        ...INK,
      }),
      "ArmyTintPass",
    );
    this.u = uniformsOf(gl, this.program);
    this.kept = new KeptPicture(gl, mapW, mapH, "ArmyTintPass.kept", STEP_MS);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  /** The armies to draw (kept by MapRenderer across context losses). */
  setState(state: ArmyTintState): void {
    this.state = state;
    this.uploaded = -1;
  }

  /** The countries' colours changed. */
  setPalette(palette: Float32Array): void {
    this.ink.set(palette);
  }

  /** Some land changed hands since the last frame. */
  landTaken(): void {
    this.lands++;
  }

  /** Has the armies ready for draw(): before anything is drawn on screen. */
  keep(sight: Sight, view: View, zoom: number, nowMs: number): void {
    const s = this.ready();
    if (s === null) return;
    const { places } = s;
    const css = (zoom * renderScale()) / renderDpr();
    const swarm = this.soldiers(places);
    this.near = swarm !== null && css >= SOLDIERS_FROM;
    if (this.near && swarm !== null) {
      swarm.prepare(view, css, this.lands, nowMs);
      if (swarm.paintsBody) return;
    }
    const rings = s.rings(nowMs, 0).length > 0;
    const key = [
      places.version,
      this.lands,
      s.mine,
      this.near,
      places.alpha(nowMs),
      s.focus(nowMs),
      rings ? `${nowMs} ${zoom}` : "",
    ].join();
    this.kept.prepare(sight, 1, key, (camera) =>
      this.drawShade(s, camera, zoom, nowMs),
    );
  }

  /** `kept`: for the camera of the last keep(), whose picture will do. */
  draw(
    cameraMatrix: Float32Array,
    zoom: number,
    nowMs: number,
    kept: boolean,
  ): void {
    const s = this.ready();
    if (s === null) return;
    const { gl } = this;
    const swarm = kept && this.near ? (this.swarm ?? null) : null;
    if (swarm?.paintsBody !== true) {
      if (!kept || !this.kept.draw(cameraMatrix)) {
        this.drawShade(s, cameraMatrix, zoom, nowMs);
      }
    }
    if (swarm !== null) {
      swarm.draw(cameraMatrix, this.vao, s.mine, s.focus(nowMs), (u) =>
        this.setDust(u, s, zoom, nowMs),
      );
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(null);
  }

  /** Those seen one by one: ready with the first armies, not in the middle of
   *  the first zoom. Null on a card that can't: the shade will do. */
  private soldiers(places: ArmyPlaces): ArmySwarm | null {
    if (this.swarm !== undefined) return this.swarm;
    try {
      this.swarm = new ArmySwarm(
        this.gl,
        this.tileTex,
        this.terrainTex,
        this.mapW,
        this.mapH,
        places,
        this.grids!,
        this.ink,
        this.drift,
      );
    } catch (e) {
      console.warn("No soldiers one by one:", e);
      this.swarm = null;
    }
    return this.swarm;
  }

  /** The state, sent to the graphics card; null as long as there is none. */
  private ready(): ArmyTintState | null {
    const s = this.state;
    if (s === null || s.places.version === 0) return null;
    if (s.places.version !== this.uploaded) this.upload(s.places);
    return s;
  }

  private upload(p: ArmyPlaces): void {
    const { gl } = this;
    const grid = (data: Uint16Array) =>
      createTexture2D(gl, {
        width: p.cw,
        height: p.ch,
        internalFormat: gl.RGBA16UI,
        format: gl.RGBA_INTEGER,
        type: gl.UNSIGNED_SHORT,
        data,
        filter: gl.NEAREST,
      });
    this.uploaded = p.version;
    if (this.grids === null) {
      this.grids = { standing: grid(p.standing), walking: grid(p.walking) };
      return;
    }
    gl.activeTexture(gl.TEXTURE0);
    for (const [tex, data] of [
      [this.grids.standing, p.standing],
      [this.grids.walking, p.walking],
    ] as const) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        p.cw,
        p.ch,
        gl.RGBA_INTEGER,
        gl.UNSIGNED_SHORT,
        data,
      );
    }
  }

  private drawShade(
    s: ArmyTintState,
    cameraMatrix: Float32Array,
    zoom: number,
    nowMs: number,
  ): void {
    const { gl, u } = this;
    const { places } = s;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(u("uCamera"), false, cameraMatrix);
    gl.uniform2f(u("uMapSize"), this.mapW, this.mapH);
    [
      ["uTiles", this.tileTex],
      ["uStanding", this.grids!.standing],
      ["uWalking", this.grids!.walking],
      ["uInk", this.ink.tex],
      ["uDrift", this.drift],
    ].forEach(([name, tex], unit) => {
      gl.uniform1i(u(name as string), unit);
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex as WebGLTexture);
    });
    gl.uniform1f(u("uAlpha"), places.alpha(nowMs));
    gl.uniform1f(u("uCell"), places.cell);
    // Close enough, those on the way are dots of their own.
    gl.uniform1i(u("uWalkers"), this.near ? 0 : 1);
    gl.uniform1f(u("uWalkersFull"), places.fullOfWalkers() / places.cell ** 2);
    gl.uniform1ui(u("uMine"), s.mine);
    gl.uniform1f(u("uFocus"), s.focus(nowMs));
    gl.uniform1f(u("uNow"), places.clock(nowMs) % 36000);
    this.setDust(u, s, zoom, nowMs);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  /** The uniforms of army-dust.glsl. */
  private setDust(
    u: (name: string) => WebGLUniformLocation | null,
    s: ArmyTintState,
    zoom: number,
    nowMs: number,
  ): void {
    const { gl } = this;
    const px = 1 / Math.max(0.01, zoom);
    const rings = s.rings(nowMs, RING_PX * px);
    gl.uniform1f(u("uSpeck"), Math.max(1, Math.ceil(SPECK_PX * px)));
    gl.uniform1i(u("uRingCount"), rings.length / 4);
    if (rings.length > 0) gl.uniform4fv(u("uRings"), rings);
  }

  dispose(): void {
    const { gl } = this;
    this.kept.dispose();
    this.swarm?.dispose();
    this.ink.dispose();
    gl.deleteTexture(this.drift);
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.quad);
    if (this.grids === null) return;
    gl.deleteTexture(this.grids.standing);
    gl.deleteTexture(this.grids.walking);
  }
}
