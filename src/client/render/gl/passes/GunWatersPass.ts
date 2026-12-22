/**
 * GunWatersPass — SovNation: the strip of water under the guns of the coastal
 * batteries (frame/derive/GunWaters.ts), buoys along its outer edge. What is
 * drawn is what is shelled, tile for tile. Quiet until one of the player's
 * ships comes near, and gone from afar: there are dozens of them late in a
 * game.
 *
 * Layers: "guns", always there; the others while someone asks (a battery
 * being placed or pointed at), brighter. One instanced quad per square of the
 * map that holds some, all squares of a layer in one texture.
 */

import {
  GUN_BUOY,
  GUN_EDGE,
  GUN_RING,
  GUN_SHORE,
  GUN_SIDE_SHIFT,
  GUN_SQUARE,
  type GunSquare,
} from "../../frame/derive/GunWaters";
import fragSrc from "../shaders/gun-waters/gun-waters.frag.glsl?raw";
import vertSrc from "../shaders/gun-waters/gun-waters.vert.glsl?raw";
import { effectPixel } from "../utils/EffectPixel";
import { createProgram, shaderSrc } from "../utils/GlUtils";

export type GunLayer = "guns" | "reach" | "ghost";

/** Squares side by side in a layer's texture. */
const SLOTS_ACROSS = 32;
/** Seconds a square takes to come. */
const COMES = 0.8;
/** Floats per instance. */
const STRIDE = 4;
/** Ships looked at: the one being sent, then those on screen, from its middle
 *  out. */
const SHIPS = 24;
/** A ship this far off the screen still wakes what is on it, tiles. */
const SHIP_REACH = 46;
/** Device pixels a tile under which only what is asked for is drawn. */
const LEAST_TILE = 2;

interface Slot {
  slot: number;
  since: number;
}

class Layer {
  readonly texture: WebGLTexture;
  readonly vao: WebGLVertexArrayObject;
  private readonly instances: WebGLBuffer;
  private readonly slots = new Map<number, Slot & GunSquare>();
  private free: number[] = [];
  private rows = 0;
  count = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    quad: WebGLBuffer,
  ) {
    this.texture = gl.createTexture()!;
    this.instances = gl.createBuffer()!;
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, STRIDE, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);
  }

  update(squares: readonly GunSquare[], now: number): void {
    if (squares.length === 0) return;
    const gl = this.gl;
    const fresh: (Slot & GunSquare)[] = [];
    for (const square of squares) {
      const key = square.y * 65536 + square.x;
      const was = this.slots.get(key);
      if (square.tiles === null) {
        if (was === undefined) continue;
        this.slots.delete(key);
        this.free.push(was.slot);
        continue;
      }
      const slot = was?.slot ?? this.free.pop() ?? this.slots.size;
      const kept = { ...square, slot, since: was?.since ?? now };
      this.slots.set(key, kept);
      fresh.push(kept);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    const needed = Math.ceil(
      (this.slots.size + this.free.length) / SLOTS_ACROSS,
    );
    if (needed > this.rows) {
      this.grow(needed);
      for (const square of this.slots.values()) this.upload(square);
    } else {
      for (const square of fresh) this.upload(square);
    }
    const data = new Float32Array(this.slots.size * STRIDE);
    let i = 0;
    for (const { x, y, slot, since } of this.slots.values()) {
      data.set([x, y, slot, since], i);
      i += STRIDE;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    this.count = this.slots.size;
  }

  private grow(needed: number): void {
    const gl = this.gl;
    this.rows = Math.max(4, needed, this.rows * 2);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8UI,
      SLOTS_ACROSS * GUN_SQUARE,
      this.rows * GUN_SQUARE,
      0,
      gl.RED_INTEGER,
      gl.UNSIGNED_BYTE,
      null,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private upload({ slot, tiles }: Slot & GunSquare): void {
    const gl = this.gl;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      (slot % SLOTS_ACROSS) * GUN_SQUARE,
      Math.floor(slot / SLOTS_ACROSS) * GUN_SQUARE,
      GUN_SQUARE,
      GUN_SQUARE,
      gl.RED_INTEGER,
      gl.UNSIGNED_BYTE,
      tiles,
    );
  }

  dispose(): void {
    this.gl.deleteTexture(this.texture);
    this.gl.deleteBuffer(this.instances);
    this.gl.deleteVertexArray(this.vao);
  }
}

export class GunWatersPass {
  private readonly program: WebGLProgram;
  private readonly quad: WebGLBuffer;
  private readonly layers = new Map<GunLayer, Layer>();
  private readonly u: Record<
    | "uCamera"
    | "uTiles"
    | "uPixel"
    | "uTilePx"
    | "uTime"
    | "uAsked"
    | "uNow"
    | "uShips"
    | "uShipCount",
    WebGLUniformLocation | null
  >;
  /** x, y of each of the player's ships. */
  private ships: readonly number[] = [];
  private aim: { x: number; y: number } | null = null;
  private readonly shipData = new Float32Array(SHIPS * 2);

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.program = createProgram(
      gl,
      shaderSrc(vertSrc, {
        GUN_SQUARE,
        SLOTS_ACROSS,
        COMES,
      }),
      shaderSrc(fragSrc, {
        GUN_BUOY,
        GUN_EDGE,
        GUN_RING,
        GUN_SHORE,
        GUN_SIDE_SHIFT,
        SHIPS,
      }),
      "GunWatersPass",
    );
    const at = (name: string) => gl.getUniformLocation(this.program, name);
    this.u = {
      uCamera: at("uCamera"),
      uTiles: at("uTiles"),
      uPixel: at("uPixel"),
      uTime: at("uTime"),
      uAsked: at("uAsked"),
      uNow: at("uNow"),
      uTilePx: at("uTilePx"),
      uShips: at("uShips"),
      uShipCount: at("uShipCount"),
    };
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );
  }

  /** The squares of a layer that changed. */
  update(name: GunLayer, squares: readonly GunSquare[]): void {
    let layer = this.layers.get(name);
    if (layer === undefined) {
      if (squares.length === 0) return;
      this.layers.set(name, (layer = new Layer(this.gl, this.quad)));
    }
    layer.update(squares, performance.now() / 1000);
  }

  /** Where the ships of the player are: x, y, x, y... */
  setShips(ships: readonly number[]): void {
    this.ships = ships;
  }

  /** Where the player is about to send one. */
  setAim(at: { x: number; y: number } | null): void {
    this.aim = at;
  }

  /** `zoom` in CSS pixels a tile, `tilePx` in the screen's own, `seconds` of
   *  the game. */
  draw(
    camera: Float32Array,
    zoom: number,
    tilePx: number,
    seconds: number,
  ): void {
    const gl = this.gl;
    let ready = false;
    for (const [name, layer] of this.layers) {
      if (layer.count === 0) continue;
      if (name === "guns" && tilePx < LEAST_TILE) continue;
      if (!ready) {
        ready = true;
        gl.useProgram(this.program);
        gl.uniformMatrix3fv(this.u.uCamera, false, camera);
        gl.uniform1f(this.u.uPixel, Math.min(4, effectPixel(zoom)));
        gl.uniform1f(this.u.uTilePx, tilePx);
        gl.uniform1i(this.u.uShipCount, this.shipsInView(camera));
        gl.uniform2fv(this.u.uShips, this.shipData);
        gl.uniform1f(this.u.uTime, seconds % 3600);
        gl.uniform1f(this.u.uNow, performance.now() / 1000);
        gl.uniform1i(this.u.uTiles, 0);
        gl.activeTexture(gl.TEXTURE0);
      }
      gl.uniform1f(this.u.uAsked, name === "guns" ? 0 : 1);
      gl.bindTexture(gl.TEXTURE_2D, layer.texture);
      gl.bindVertexArray(layer.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, layer.count);
    }
    if (ready) gl.bindVertexArray(null);
  }

  /** Puts in shipData the ships that matter on screen. Returns how many. */
  private shipsInView(camera: Float32Array): number {
    const seen: { x: number; y: number; off: number }[] = [];
    const reachX = 1 + SHIP_REACH * Math.abs(camera[0]);
    const reachY = 1 + SHIP_REACH * Math.abs(camera[4]);
    const look = (x: number, y: number, first = false) => {
      const cx = Math.abs(camera[0] * x + camera[6]);
      const cy = Math.abs(camera[4] * y + camera[7]);
      if (cx < reachX && cy < reachY)
        seen.push({ x, y, off: first ? -1 : Math.max(cx, cy) });
    };
    if (this.aim !== null) look(this.aim.x, this.aim.y, true);
    for (let i = 0; i < this.ships.length; i += 2) {
      look(this.ships[i], this.ships[i + 1]);
    }
    if (seen.length > SHIPS) seen.sort((a, b) => a.off - b.off);
    const count = Math.min(SHIPS, seen.length);
    for (let i = 0; i < count; i++) {
      this.shipData[i * 2] = seen[i].x + 0.5;
      this.shipData[i * 2 + 1] = seen[i].y + 0.5;
    }
    return count;
  }

  dispose(): void {
    for (const layer of this.layers.values()) layer.dispose();
    this.layers.clear();
    this.gl.deleteBuffer(this.quad);
    this.gl.deleteProgram(this.program);
  }
}
