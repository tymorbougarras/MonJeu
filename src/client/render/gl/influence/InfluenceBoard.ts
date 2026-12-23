/**
 * What the countries of the map are under (SovNation's influences), for the
 * shaders that show it: a small texture, one column a country, and where each
 * of those countries lies. Empty, it costs nothing: nothing is sent and
 * nobody reads it.
 */

import { CYBER_WAVE_TICKS } from "@sovnation/engine-lib/game/InfluenceRules";
import type { InfluenceKind, InfluenceVisual } from "../../types";
import type { Darkness } from "../passes/PointLightPass";
import { Under } from "../passes/StructureRings";
import influenceSrc from "../shaders/shared/influence.glsl?raw";
import { getPaletteSize } from "../utils/ColorUtils";
import { createTexture2D } from "../utils/GlUtils";
import { type Rising, risingOf, withoutLost } from "./rising";

const TICKS_A_SECOND = 10;
/** Seconds an influence stays on the map once it is over, to leave it. */
const LEAVES_IN = 4;
const ROWS = 2;
/** The land of a country is measured every so many tiles, on a map this wide
 *  at most; every twice as many on a wider one. */
const STRIDE = 4;
const WIDE = 6000;

/** Where a country's land is, tiles. */
export interface Area {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** An influence on the map, in seconds of the game. */
export interface Shown {
  visual: InfluenceVisual;
  from: number;
  to: number;
  area: Area;
  /** Where it starts from, and how far the furthest land is from there. */
  x: number;
  y: number;
  reach: number;
  /** The country touches the player's. */
  near: boolean;
  /** The land a guerrilla rises on. */
  rising: Rising | null;
}

/** Seconds from the capital's lights going out to those of the borders. */
export const CUT_WAVE = CYBER_WAVE_TICKS / TICKS_A_SECOND;

/** What the board asks about the map. */
export interface Lands {
  mapW: number;
  mapH: number;
  ownerAt(x: number, y: number): number;
  /** ... of one tile in `stride` along the row `y`, from its first. */
  ownersAlong(y: number, stride: number, into: Uint16Array): void;
  /** The player's small id, 0 when nobody plays. */
  me(): number;
}

/** A shader with influence.glsl where it says so. */
export function withInfluence(source: string): string {
  const wave = `const float CUT_WAVE = ${CUT_WAVE.toFixed(2)};\n`;
  return source.replace("#include_influence", wave + influenceSrc);
}

/** Whether it is done to `me`, or paid by them: the rest is news. */
export function isConcern(v: InfluenceVisual, me: number): boolean {
  return v.yours || (me !== 0 && (v.target === me || v.other === me));
}

/** ... or done to a country next to theirs: it matters to them. */
export function isClose(s: Pick<Shown, "visual" | "near">, me: number) {
  return s.near || isConcern(s.visual, me);
}

/** Its towns are dark: their people are under arms. */
export function isCalledUp({ visual, from, to }: Shown, now: number): boolean {
  return visual.kind === "mobilization" && now >= from && now < to;
}

/** Seconds of the game an influence goes on for on the map. A cyberattack: at
 *  the capital, the borders come a wave later at both ends. */
function spanOf(v: InfluenceVisual): [number, number] {
  let to = v.endedTick ?? v.endTick;
  if (v.kind === "cyberattack") to = Math.min(to, v.endTick - CYBER_WAVE_TICKS);
  return [v.startTick / TICKS_A_SECOND, to / TICKS_A_SECOND];
}

/** What is learnt of a country as its land is gone over. */
interface Measured extends Area {
  id: number;
  heart: { x: number; y: number };
  /** Its furthest land from there, squared. */
  far: number;
  near: boolean;
}

/** Where an influence starts from: its own tile, else the middle of the land. */
function heartOf(
  { tile }: InfluenceVisual,
  mapW: number,
  { minX, minY, maxX, maxY }: Area = { minX: 0, minY: 0, maxX: 0, maxY: 0 },
): { x: number; y: number } {
  return tile === null
    ? { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }
    : { x: tile % mapW, y: Math.floor(tile / mapW) };
}

export class InfluenceBoard {
  private readonly tex: WebGLTexture;
  private readonly data: Float32Array;
  private readonly width = getPaletteSize();
  private readonly stride: number;
  private list: Shown[] = [];
  private stale = false;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly lands: Lands,
  ) {
    this.stride = lands.mapW > WIDE ? STRIDE * 2 : STRIDE;
    this.data = new Float32Array(this.width * ROWS * 4);
    this.tex = createTexture2D(gl, {
      width: this.width,
      height: ROWS,
      internalFormat: gl.RGBA32F,
      format: gl.RGBA,
      type: gl.FLOAT,
      data: this.data,
    });
  }

  /** Every influence under way, those that have just ended included. */
  set(visuals: readonly InfluenceVisual[]): void {
    const known = new Map(this.list.map((s) => [s.visual.id, s]));
    const fresh = visuals.filter((v) => !known.has(v.id));
    const measured = this.measure(fresh);
    this.list = visuals.map((visual) => {
      const [from, to] = spanOf(visual);
      const was = known.get(visual.id) ?? measured.get(visual.id)!;
      return { ...was, visual, from, to, rising: this.risingOn(visual, was) };
    });
    this.stale = true;
  }

  /** The land a guerrilla rises on, less where soldiers chased them off. */
  private risingOn(v: InfluenceVisual, was: Shown): Rising | null {
    if (v.kind !== "guerrilla" || v.tiles === null) return was.rising;
    const { mapW } = this.lands;
    if (was.rising === null) return risingOf(v.tiles, mapW, v.id);
    // Once it is over the list is what came back.
    if (v.endedTick !== null || v.tiles === was.visual.tiles) return was.rising;
    return withoutLost(was.rising, v.tiles, mapW);
  }

  /** The whole map changed hands (its first picture, a new context): where
   *  each country lies is looked at again. */
  measureAgain(): void {
    if (this.list.length === 0) return;
    const measured = this.measure(this.list.map((s) => s.visual));
    this.list = this.list.map((s) => {
      const { area, x, y, reach, near } = measured.get(s.visual.id)!;
      return { ...s, area, x, y, reach, near };
    });
    this.stale = true;
  }

  /** Those of a kind that show at this second of the game. */
  shown(kind: InfluenceKind, now: number): Shown[] {
    return this.list.filter(
      (s) => s.visual.kind === kind && now >= s.from && now < s.to + LEAVES_IN,
    );
  }

  /**
   * The countries without power at this second of the game, and those whose
   * towns are dark: whether the light at (x, y) is out for `country`. Null
   * when they all have some.
   */
  darkness(now: number): Darkness | null {
    const cuts = this.shown("cyberattack", now);
    const levies = this.list.filter((s) => isCalledUp(s, now));
    if (cuts.length === 0 && levies.length === 0) return null;
    return (country, x, y, town) =>
      (town === true && levies.some((s) => s.visual.target === country)) ||
      cuts.some((s) => {
        if (s.visual.target !== country) return false;
        const far = Math.hypot(x - s.x, y - s.y) / s.reach;
        const late = Math.min(1, far) * CUT_WAVE + 0.15;
        return now >= s.from + late && now < s.to + late;
      });
  }

  /** What a country is under as a whole; without power, only that counts. */
  under(country: number, now: number): Under {
    let all: number = Under.Nothing;
    for (const { visual, from, to } of this.list) {
      if (visual.target !== country || now < from) continue;
      if (visual.kind === "cyberattack" && now < to + CUT_WAVE + 1) {
        return Under.NoPower;
      }
      if (now >= to) continue;
      if (visual.kind === "embargo") all |= Under.Embargo;
      if (visual.kind === "mobilization") all |= Under.Levy;
    }
    return all;
  }

  /** All of them, whether they show or not. */
  get all(): readonly Shown[] {
    return this.list;
  }

  /** A country that grows takes its influences with it. */
  tileTaken(x: number, y: number, to: number): void {
    const me = this.lands.me();
    for (const s of this.list) {
      const { target } = s.visual;
      if (to === me && !s.near) s.near = this.touches(target, x, y);
      if (target !== to) continue;
      const { area } = s;
      area.minX = Math.min(area.minX, x);
      area.minY = Math.min(area.minY, y);
      area.maxX = Math.max(area.maxX, x + 1);
      area.maxY = Math.max(area.maxY, y + 1);
      s.near ||= this.touches(me, x, y);
    }
  }

  /** A country holds land a step away from here. */
  private touches(country: number, x: number, y: number): boolean {
    const { mapW, mapH, ownerAt } = this.lands;
    const { stride } = this;
    if (country === 0) return false;
    return (
      (x >= stride && ownerAt(x - stride, y) === country) ||
      (x + stride < mapW && ownerAt(x + stride, y) === country) ||
      (y >= stride && ownerAt(x, y - stride) === country) ||
      (y + stride < mapH && ownerAt(x, y + stride) === country)
    );
  }

  /**
   * Finds the land of the countries that are now under something: once over
   * the whole map, in the middle of a game, so it does as little as it can.
   */
  private measure(fresh: readonly InfluenceVisual[]): Map<number, Shown> {
    const found = new Map<number, Shown>();
    if (fresh.length === 0) return found;
    const { mapW, mapH } = this.lands;
    const { stride } = this;
    const targets: Measured[] = [];
    /** By small id: the place of a country in `targets`, plus one. */
    const known = new Uint16Array(this.width);
    for (const v of fresh) {
      const none = { minX: mapW, minY: mapH, maxX: -1, maxY: -1 };
      const heart = heartOf(v, mapW);
      const same = targets[known[v.target] - 1];
      if (same === undefined) {
        targets.push({ ...none, id: v.target, heart, far: 0, near: false });
        known[v.target] = targets.length;
      } else if (v.kind === "cyberattack") same.heart = heart;
    }
    const me = this.lands.me();
    const owners = new Uint16Array(Math.ceil(mapW / stride));
    for (let y = 0; y < mapH; y += stride) {
      this.lands.ownersAlong(y, stride, owners);
      for (let i = 0; i < owners.length; i++) {
        const n = known[owners[i]];
        if (!n) continue;
        const x = i * stride;
        const t = targets[n - 1];
        if (x < t.minX) t.minX = x;
        if (x > t.maxX) t.maxX = x;
        if (y < t.minY) t.minY = y;
        if (y > t.maxY) t.maxY = y;
        const { heart } = t;
        const far = (x - heart.x) ** 2 + (y - heart.y) ** 2;
        if (far > t.far) t.far = far;
        t.near ||= this.touches(me, x, y);
      }
    }
    for (const visual of fresh) {
      const t = targets[known[visual.target] - 1];
      const { x, y } = heartOf(visual, mapW, t);
      const area = {
        minX: t.minX - stride,
        minY: t.minY - stride,
        maxX: t.maxX + stride,
        maxY: t.maxY + stride,
      };
      const reach = Math.max(1, Math.sqrt(t.far));
      const place = { area, x, y, reach, near: t.near, rising: null };
      found.set(visual.id, { visual, from: 0, to: 0, ...place });
    }
    return found;
  }

  /**
   * Gives the program at work what influence.glsl reads, on texture `unit`.
   * `now`: seconds of the game.
   */
  use(
    uniform: (name: string) => WebGLUniformLocation | null,
    unit: number,
    now: number,
  ): void {
    const { gl } = this;
    gl.uniform1f(uniform("uInfluenceNow"), this.list.length === 0 ? -1 : now);
    // Nothing on another unit is touched: whoever draws has set them up.
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    this.send();
    gl.uniform1i(uniform("uInfluence"), unit);
  }

  /** To the texture that is bound. */
  private send(): void {
    if (!this.stale) return;
    this.stale = false;
    const { gl, data, width } = this;
    data.fill(-1);
    for (const { visual, from, to, x, y, reach } of this.list) {
      const at = visual.target * 4;
      if (visual.kind === "cyberattack") {
        data.set([from, to, x, y], at);
        data[width * 4 + at] = reach;
      } else if (visual.kind === "mobilization") {
        data[width * 4 + at + 1] = from;
        data[width * 4 + at + 2] = to;
      }
    }
    const size = [width, ROWS] as const;
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ...size, gl.RGBA, gl.FLOAT, data);
  }

  dispose(): void {
    this.gl.deleteTexture(this.tex);
  }
}
