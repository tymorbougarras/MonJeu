/**
 * BridgePass — the military bridges, over the ships that pass under them, and
 * whoever crosses them. Each has a small picture of its own, worked out when
 * it comes into view and again whenever it changes (places/BridgeLife.ts);
 * from afar it is a plain bar, that fills with the colour of whoever goes
 * over.
 */

import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { BRIDGE_BUILD_TICKS } from "@sovnation/engine-lib/game/BridgeRules";
import { unitsOfType } from "../../frame/UnitStates";
import type { BridgePlan, UnitState } from "../../types";
import {
  backSnaps,
  brawl,
  mends,
  middleSinks,
  pierDown,
  planksDown,
  smoulders,
} from "../effects/bridge";
import { PLANKS, SINKS, SNAPS, WRECK } from "../effects/bridgeTimes";
import { empLeft, empOver } from "../effects/emp";
import type { FrontKnowledge } from "../effects/FrontKnowledge";
import type { Kitchen } from "../effects/recipes";
import { Concern, concernOf, warHeat } from "../effects/warHeat";
import {
  type BridgeFacts,
  BridgeLife,
  type BridgeSense,
  type Reach,
} from "../places/BridgeLife";
import { OWN, piersOf } from "../places/BridgeModel";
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
/** Land that changes hands so near a bridge has to do with it, tiles. */
const NEARBY = 45;
/** The army that may go over is looked for so far behind each bank, tiles. */
const BEHIND = 7;
/** Ticks what was hit burns, before someone comes to mend it. */
const BURNS = 80;
/** Pictures worked out anew in one frame, at most. */
const ANEW = 2;
/** Shots at each end of a fight fly this far at most, tiles. */
const BRAWL_ROOM = 2;

/** One on screen: what is drawn of it. */
interface Seen {
  /** Its bank and the other, the middle of each tile. */
  x: number;
  y: number;
  dx: number;
  dy: number;
  style: number;
  life: BridgeLife;
  tex: WebGLTexture | null;
}

interface Bridge extends Seen {
  id: number;
  unit: UnitState;
  /** What has been shown of it with sparks and spray. */
  piers: number;
  planks: number;
  fell: number;
  heat: number;
  off: boolean;
}

/** What the pass asks of the rest of the map. */
export interface BridgeHost {
  /** Who owns a tile. */
  ownerAt(x: number, y: number): number;
  styleAt(x: number, y: number): number;
  knowledge(): FrontKnowledge;
  brush(x: number, y: number, concern: Concern): Kitchen | null;
}

export class BridgePass {
  private readonly program: WebGLProgram;
  private readonly at: (name: string) => WebGLUniformLocation | null;
  private readonly vao: WebGLVertexArrayObject;
  private readonly quad: WebGLBuffer;
  private readonly bridges = new Map<number, Bridge>();
  /** The one in hand, a click away. */
  private plan: (Seen & { allowed: boolean }) | null = null;
  private tick = 0;
  /** The first units to be told of stood there before. */
  private told = false;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly paletteTex: WebGLTexture,
    /** What the materials look like (PlacesPass). */
    private readonly paints: WebGLTexture,
    private readonly mapW: number,
    private readonly mapH: number,
    private readonly host: BridgeHost,
  ) {
    const defines = {
      PALETTE_SIZE: getPaletteSize(),
      OWN,
      ATLAS_PX: PX,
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

  // ------------------------------------------------------------ each tick

  /** One tile changed hands. */
  tileTaken(x: number, y: number, from: number, to: number): void {
    for (const b of this.bridges.values()) {
      const near =
        Math.abs(b.x + b.dx / 2 - x) <= NEARBY &&
        Math.abs(b.y + b.dy / 2 - y) <= NEARBY;
      b.life.landTaken(this.tick, from, to, near);
    }
  }

  /** The units of the map at this tick, after the effects' own. */
  update(units: ReadonlyMap<number, UnitState>, tick: number): void {
    this.tick = tick;
    const now = performance.now() / 1000;
    for (const u of unitsOfType(units, UnitType.MilitaryBridge)) {
      if (!u.isActive || u.targetTile === null) continue;
      const b = this.bridges.get(u.id) ?? this.meet(u, u.targetTile);
      b.unit = u;
      b.life.tell(this.factsOf(b, tick), now, this.senseOf(b, tick));
      this.show(b);
    }
    this.told = true;
    for (const [id, b] of this.bridges) {
      if (units.get(id)?.isActive === true) continue;
      const pulled = b.unit.markedForDeletion !== false;
      b.life.finish(pulled ? "pulled" : "broken", now);
      if (b.life.over(now)) {
        this.gl.deleteTexture(b.tex);
        this.bridges.delete(id);
      } else this.show(b);
    }
  }

  private meet(u: UnitState, target: number): Bridge {
    const x = u.pos % this.mapW;
    const y = (u.pos - x) / this.mapW;
    const fx = target % this.mapW;
    const fy = (target - fx) / this.mapW;
    const dx = fx - x;
    const dy = fy - y;
    const b: Bridge = {
      id: u.id,
      unit: u,
      x: x + 0.5,
      y: y + 0.5,
      dx,
      dy,
      style: this.host.styleAt(x, y),
      life: new BridgeLife(dx, dy),
      piers: this.told ? 0 : Infinity,
      planks: 0,
      fell: 0,
      heat: 0,
      off: false,
      tex: null,
    };
    this.bridges.set(u.id, b);
    return b;
  }

  private factsOf(b: Bridge, tick: number): BridgeFacts {
    const u = b.unit;
    const ends = (at: number | null | undefined) =>
      typeof at === "number" && at > tick ? at : null;
    const dark = ends(u.disabledEnd);
    const struck = ends(u.conversionEnd);
    const shut =
      struck !== null
        ? { start: u.conversionStart ?? tick, end: struck, struck: true }
        : dark !== null
          ? { start: u.disabledStart ?? tick, end: dark, struck: false }
          : null;
    const since = u.constructionStartTick ?? tick;
    return {
      tick,
      near: this.host.ownerAt(b.x - 0.5, b.y - 0.5),
      far: this.host.ownerAt(b.x + b.dx - 0.5, b.y + b.dy - 0.5),
      building:
        u.underConstruction && shut === null
          ? { start: since, end: since + BRIDGE_BUILD_TICKS }
          : null,
      shut,
    };
  }

  private senseOf(b: Bridge, tick: number): BridgeSense {
    const known = this.host.knowledge();
    const { ux, uy } = b.life.room;
    return {
      attack: (a, c) => known.attack(a, c),
      retreats: (a, c) => known.retreats(a, c),
      home: (a) => known.home(a),
      barred: (a, c) => known.barred(a, c, tick),
      army: (a) => {
        const dark = (x: number, y: number) =>
          known.armies?.places.darknessAround(a, x, y) ?? 0;
        return [
          dark(b.x - ux * BEHIND, b.y - uy * BEHIND),
          dark(b.x + b.dx + ux * BEHIND, b.y + b.dy + uy * BEHIND),
        ];
      },
    };
  }

  /** The bridge a click would build. */
  setPlan(p: BridgePlan | null): void {
    const was = this.plan;
    if (p === null) {
      if (was !== null) this.gl.deleteTexture(was.tex);
      this.plan = null;
      return;
    }
    const [x, y] = [p.x + 0.5, p.y + 0.5];
    const same = (b: Seen) =>
      b.x === x && b.y === y && b.dx === p.dx && b.dy === p.dy;
    if (was !== null && same(was)) {
      was.allowed = p.allowed;
      return;
    }
    this.setPlan(null);
    const { dx, dy, allowed } = p;
    const life = new BridgeLife(dx, dy);
    life.near = this.host.ownerAt(p.x, p.y);
    life.far = this.host.ownerAt(p.x + dx, p.y + dy);
    const style = this.host.styleAt(p.x, p.y);
    this.plan = { x, y, dx, dy, style, life, tex: null, allowed };
  }

  // ---------------------------------------------------- sparks and spray

  private show(b: Bridge): void {
    const known = this.host.knowledge();
    const { life } = b;
    const [one, other] = life.parties;
    const concern = concernOf(known.me(), one, other);
    life.quiet = concern === Concern.Others;
    const look = life.standsNow;
    const k = this.host.brush(b.x + b.dx / 2, b.y + b.dy / 2, concern);
    this.work(b, k, look.piers, look.planks);
    if (life.broke) {
      if (k !== null) this.fall(b, k);
      return;
    }
    if (k !== null) this.hurt(b, k);
    const front = life.front();
    const heat = front === null ? 0 : this.heatOf(one, other, known);
    b.heat += (heat - b.heat) * 0.2;
    if (k === null || front === null) return;
    const [x, y] = this.spot(b, front);
    const ahead = life.balance >= 0.5;
    const { ux, uy } = life.room;
    brawl(k, {
      x,
      y,
      way: Math.atan2(uy, ux) + (ahead ? 0 : Math.PI),
      heat: concern === Concern.Others ? b.heat * 0.7 : b.heat,
      balance: Math.max(life.balance, 1 - life.balance),
      room: BRAWL_ROOM,
      taker: [1, 1, 1],
      loser: [1, 1, 1],
    });
  }

  private heatOf(one: number, other: number, known: FrontKnowledge): number {
    const out = known.attack(one, other);
    const back = known.attack(other, one);
    const [by, foe] = out >= back ? [one, other] : [other, one];
    const me = known.me();
    return warHeat({
      sent: Math.max(out, back),
      answer: Math.min(out, back),
      home: known.home(foe),
      great: known.great(),
      mine: by === me || foe === me ? known.army(me) : 0,
    });
  }

  /** Short circuits while an EMP missile keeps it off; fire, then welders,
   *  on what was blown out of it. */
  private hurt(b: Bridge, k: Kitchen): void {
    const { tick } = this;
    const { long } = b.life.room;
    const off = (b.unit.disabledEnd ?? 0) > tick;
    if (off) empLeft(k, ...this.spot(b, long * k.random()));
    else if (b.off) empOver(k, ...this.spot(b, long / 2));
    b.off = off;
    const { holes } = b.life.standsNow;
    if (holes === 0) return;
    const since = tick - (b.unit.conversionStart ?? tick);
    const side = k.random() < 0.5 ? -1 : 1;
    const edge = this.spot(b, long / 2 + (side * holes * long) / 2 / PLANKS);
    if (since < BURNS) smoulders(k, ...edge, 1 - since / BURNS);
    else mends(k, ...edge);
  }

  /** Piers and planks that have just come down. */
  private work(
    b: Bridge,
    k: Kitchen | null,
    piers: number,
    planks: number,
  ): void {
    const at = piersOf(b.life.room.long);
    const done = Math.min(at.length, Math.ceil(piers));
    if (b.piers !== Infinity && done > b.piers) {
      if (k !== null) pierDown(k, ...this.spot(b, at[done - 1], 1));
      b.piers = done;
    }
    if (planks > b.planks && b.piers !== Infinity && k !== null) {
      const bay = b.life.room.long / PLANKS;
      planksDown(k, ...this.spot(b, (planks - 0.5) * bay));
    }
    b.planks = planks;
  }

  private fall(b: Bridge, k: Kitchen): void {
    const since = b.life.sinceEnd;
    const { long } = b.life.room;
    const [x, y] = this.spot(b, long / 2);
    if (b.fell === 0 && since >= SNAPS) {
      b.fell = 1;
      backSnaps(k, x, y);
    }
    if (b.fell === 1 && since >= SINKS) {
      b.fell = 2;
      middleSinks(
        k,
        ...this.spot(b, long * 0.32, 1),
        ...this.spot(b, long * 0.68, 1),
      );
    }
    if (b.fell < 2) return;
    const left = 1 - since / (WRECK * 0.75);
    for (const s of [0.26, 0.74]) {
      if (left > 0) smoulders(k, ...this.spot(b, long * s), left);
    }
  }

  /** The place `s` atlas pixels along the deck, or on the water under it. */
  private spot(b: Bridge, s: number, low = 0): [number, number] {
    const { ux, uy } = b.life.room;
    return [b.x + (s * ux) / PX, b.y + (s * uy) / PX - (low === 0 ? 1.2 : 0)];
  }

  // -------------------------------------------------------------- drawing

  /** `zoom`: screen pixels a tile; `game`: seconds of the game. */
  draw(
    camera: Float32Array,
    zoom: number,
    light: Daylight,
    game: number,
  ): void {
    const { plan } = this;
    if ((this.bridges.size === 0 && plan === null) || zoom < SHOWS) return;
    const shown: Seen[] = [];
    for (const b of this.bridges.values()) {
      if (inView(b, camera)) shown.push(b);
    }
    if (shown.length === 0 && plan === null) return;
    const now = performance.now() / 1000;
    const near = Math.min(1, Math.max(0, (zoom - BAR) / (PICTURE - BAR)));
    const budget = { left: ANEW };
    for (const b of plan === null ? shown : [...shown, plan]) {
      b.life.advance(now, game);
      if (near > 0) this.paint(b, budget);
    }
    // The northern ones first: what is nearer hides what is behind.
    shown.sort((a, b) => a.y - b.y);
    if (plan !== null) shown.push(plan);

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
    gl.uniform1f(at("uNow"), now);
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
    for (const b of shown) this.drawOne(b, near, now);
    gl.bindVertexArray(null);
  }

  private drawOne(b: Seen, near: number, now: number): void {
    const { gl, at } = this;
    const { x, y, dx, dy, life } = b;
    const { w, h, foot, long } = life.room;
    if (near > 0) {
      const left = x - foot[0] / PX;
      const top = y - foot[1] / PX;
      gl.uniform4f(at("uBox"), left, top, left + w / PX, top + h / PX);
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
    gl.uniform2f(at("uSize"), w, h);
    gl.uniform2f(at("uFoot"), x + dx / 2, y + dy / 2);
    gl.uniform4f(at("uEnds"), x, y, x + dx, y + dy);
    gl.uniform4f(at("uWho"), life.near, life.far, life.out.who, life.back.who);
    const look = life.standsNow;
    gl.uniform1f(at("uLaid"), Math.min(look.steel, long) / PX);
    gl.uniform1f(at("uGap"), look.broken === 3 ? (long * 0.15) / PX : 0);
    gl.uniform1f(at("uShut"), life.closed ? 1 : 0);
    gl.uniform1f(at("uLamps"), life.lit ? 1 : 0);
    gl.uniform1f(at("uShows"), life.shows(now));
    this.reach("uOut", life.reach(life.out));
    this.reach("uBack", life.reach(life.back));
    gl.uniform1i(at("uStyle"), b.style);
    const planned = b === this.plan ? (this.plan.allowed ? 1 : 2) : 0;
    gl.uniform1f(at("uPlan"), planned);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  private reach(name: string, r: Reach): void {
    const [from, to] = r ?? [1, 0];
    this.gl.uniform2f(this.at(name), from / PX, to / PX);
  }

  /** Sends its picture, if it changed. */
  private paint(b: Seen, budget: { left: number }): void {
    const data = b.life.picture(budget);
    if (data === null && b.tex !== null) return;
    const { gl } = this;
    const { w, h } = b.life.room;
    gl.activeTexture(gl.TEXTURE0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (b.tex === null) {
      b.tex = createTexture2D(gl, {
        width: w,
        height: h,
        internalFormat: gl.RG8,
        format: gl.RG,
        type: gl.UNSIGNED_BYTE,
        data,
      });
    } else {
      gl.bindTexture(gl.TEXTURE_2D, b.tex);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        w,
        h,
        gl.RG,
        gl.UNSIGNED_BYTE,
        data,
      );
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  }

  dispose(): void {
    const { gl } = this;
    for (const b of this.bridges.values()) gl.deleteTexture(b.tex);
    this.bridges.clear();
    this.setPlan(null);
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.quad);
  }
}

/** Whether any of it shows on screen, for a world → clip matrix. */
function inView(b: Seen, camera: Float32Array): boolean {
  const { dx, dy } = b;
  const x = camera[0] * (b.x + dx / 2) + camera[6];
  const y = camera[4] * (b.y + dy / 2) + camera[7];
  return (
    Math.abs(x) <= 1 + (Math.abs(dx) / 2 + ROOM) * Math.abs(camera[0]) &&
    Math.abs(y) <= 1 + (Math.abs(dy) / 2 + ROOM) * Math.abs(camera[4])
  );
}
