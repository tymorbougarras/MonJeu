/**
 * BridgePass — the military bridges, over the ships that pass under them.
 * Each has a small picture of its own (places/BridgeModel.ts), worked out when
 * it first comes into view and again whenever it changes; from afar it is a
 * plain bar.
 */

import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { UnitState } from "../../types";
import { type BridgeLook, bridgePicture } from "../places/BridgeModel";
import { PLACE_MATERIALS, PX } from "../places/PlaceAtlas";
import { getPaletteSize } from "../utils/ColorUtils";
import {
  createProgram,
  createTexture2D,
  shaderSrc,
  uniformsOf,
} from "../utils/GlUtils";
import type { Daylight } from "../utils/SunPosition";

import fragSrc from "../shaders/bridge/bridge.frag.glsl?raw";
import vertSrc from "../shaders/bridge/bridge.vert.glsl?raw";

/** Screen pixels a tile: under the first nothing shows, then a bar, and from
 *  the last on the bridge itself. */
const SHOWS = 0.7;
const BAR = 1.9;
const PICTURE = 2.4;
/** The room a bridge takes round its two banks, tiles. */
const ROOM = 4;
/** A pixel of the bar is at least this wide, screen pixels. */
const BAR_PIXEL = 0.9;

interface Bridge {
  unit: UnitState;
  /** Its bank and the other, tiles. */
  x: number;
  y: number;
  look: BridgeLook;
  style: number;
  /** What it was last drawn as. */
  drawn: string;
  tex: WebGLTexture | null;
  /** Of its picture, atlas pixels. */
  size: readonly [number, number];
  foot: readonly [number, number];
}

export class BridgePass {
  private readonly program: WebGLProgram;
  private readonly at: (name: string) => WebGLUniformLocation | null;
  private readonly vao: WebGLVertexArrayObject;
  private readonly quad: WebGLBuffer;
  private readonly bridges = new Map<number, Bridge>();

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly paletteTex: WebGLTexture,
    /** What the materials look like (PlacesPass). */
    private readonly paints: WebGLTexture,
    private readonly mapW: number,
    private readonly mapH: number,
    private readonly styleAt: (x: number, y: number) => number,
  ) {
    const defines = {
      PALETTE_SIZE: getPaletteSize(),
      ...Object.fromEntries(
        PLACE_MATERIALS.map((name, i) => [`M_${name.toUpperCase()}`, i]),
      ),
    };
    this.program = createProgram(
      gl,
      shaderSrc(vertSrc, defines),
      shaderSrc(fragSrc, defines),
      "BridgePass",
    );
    this.at = uniformsOf(gl, this.program);
    this.vao = gl.createVertexArray()!;
    this.quad = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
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

  /** Who stands, at each tick. */
  update(units: ReadonlyMap<number, UnitState>): void {
    let n = 0;
    for (const u of units.values()) {
      if (u.unitType !== UnitType.MilitaryBridge) continue;
      if (!u.isActive || u.targetTile === null) continue;
      n++;
      const known = this.bridges.get(u.id);
      if (known !== undefined) {
        known.unit = u;
        continue;
      }
      const x = u.pos % this.mapW;
      const y = (u.pos - x) / this.mapW;
      const fx = u.targetTile % this.mapW;
      const fy = (u.targetTile - fx) / this.mapW;
      this.bridges.set(u.id, {
        unit: u,
        x,
        y,
        look: { dx: fx - x, dy: fy - y },
        style: this.styleAt(x, y),
        drawn: "",
        tex: null,
        size: [1, 1],
        foot: [0, 0],
      });
    }
    if (n === this.bridges.size) return;
    for (const [id, b] of this.bridges) {
      if (units.get(id)?.isActive) continue;
      this.gl.deleteTexture(b.tex);
      this.bridges.delete(id);
    }
  }

  /** `zoom`: screen pixels a tile. */
  draw(camera: Float32Array, zoom: number, light: Daylight): void {
    if (this.bridges.size === 0 || zoom < SHOWS) return;
    const shown: Bridge[] = [];
    for (const b of this.bridges.values()) {
      if (inView(b, camera)) shown.push(b);
    }
    if (shown.length === 0) return;
    const near = Math.min(1, Math.max(0, (zoom - BAR) / (PICTURE - BAR)));
    if (near > 0) for (const b of shown) this.look(b);
    // The northern ones first: what is nearer hides what is behind.
    shown.sort((a, b) => a.y - b.y);

    const { gl, at } = this;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(at("uCamera"), false, camera);
    gl.uniform1f(at("uNear"), near);
    gl.uniform1f(at("uPixel"), Math.max(0.5, BAR_PIXEL / zoom));
    gl.uniform2f(at("uMapSize"), this.mapW, this.mapH);
    const { sun } = light;
    gl.uniform1i(at("uSunMode"), sun.mode === "sun" ? 1 : 0);
    if (sun.mode === "sun") {
      gl.uniform2f(at("uSun"), sun.longitude, sun.declination);
    }
    gl.uniform1f(at("uAmbient"), light.ambient);
    gl.uniform1f(at("uNightAmbient"), light.night);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.paints);
    gl.uniform1i(at("uPaints"), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
    gl.uniform1i(at("uPalette"), 2);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(at("uPicture"), 0);
    gl.bindVertexArray(this.vao);
    for (const b of shown) this.drawOne(b, near);
    gl.bindVertexArray(null);
  }

  private drawOne(b: Bridge, near: number): void {
    const { gl, at } = this;
    const x = b.x + 0.5;
    const y = b.y + 0.5;
    const { dx, dy } = b.look;
    if (near > 0) {
      const left = x - b.foot[0] / PX;
      const top = y - b.foot[1] / PX;
      gl.uniform4f(
        at("uBox"),
        left,
        top,
        left + b.size[0] / PX,
        top + b.size[1] / PX,
      );
      gl.bindTexture(gl.TEXTURE_2D, b.tex);
    } else {
      gl.uniform4f(
        at("uBox"),
        x + Math.min(0, dx) - ROOM,
        y + Math.min(0, dy) - ROOM,
        x + Math.max(0, dx) + ROOM,
        y + Math.max(0, dy) + ROOM,
      );
    }
    gl.uniform2f(at("uSize"), b.size[0], b.size[1]);
    gl.uniform2f(at("uFoot"), x + dx / 2, y + dy / 2);
    gl.uniform4f(at("uEnds"), x, y, x + dx, y + dy);
    gl.uniform1f(at("uOwner"), b.unit.ownerID);
    gl.uniform1i(at("uStyle"), b.style);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  /** Draws its picture again if it doesn't look like that any more. */
  private look(b: Bridge): void {
    const key = JSON.stringify(b.look);
    if (key === b.drawn) return;
    b.drawn = key;
    const { gl } = this;
    const p = bridgePicture(b.look);
    b.size = [p.w, p.h];
    b.foot = p.foot;
    gl.deleteTexture(b.tex);
    gl.activeTexture(gl.TEXTURE0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    b.tex = createTexture2D(gl, {
      width: p.w,
      height: p.h,
      internalFormat: gl.RG8,
      format: gl.RG,
      type: gl.UNSIGNED_BYTE,
      data: p.data,
    });
  }

  dispose(): void {
    const { gl } = this;
    for (const b of this.bridges.values()) gl.deleteTexture(b.tex);
    this.bridges.clear();
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.quad);
  }
}

/** Whether any of it shows on screen, for a world → clip matrix. */
function inView(b: Bridge, camera: Float32Array): boolean {
  const { dx, dy } = b.look;
  const x = camera[0] * (b.x + dx / 2) + camera[6];
  const y = camera[4] * (b.y + dy / 2) + camera[7];
  return (
    Math.abs(x) <= 1 + (Math.abs(dx) / 2 + ROOM) * Math.abs(camera[0]) &&
    Math.abs(y) <= 1 + (Math.abs(dy) / 2 + ROOM) * Math.abs(camera[4])
  );
}
