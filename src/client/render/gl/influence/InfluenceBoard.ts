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
import { type Rising, risingOf } from "./rising";

const TICKS_A_SECOND = 10;
/** Seconds an influence stays on the map once it is over, to leave it. */
const LEAVES_IN = 4;
const ROWS = 2;
/** The land of a country is measured every so many tiles. */
const STRIDE = 4;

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

/** Seconds of the game an influence goes on for on the map. */
function spanOf(v: InfluenceVisual): [number, number] {
  return [
    v.startTick / TICKS_A_SECOND,
    (v.endedTick ?? v.endTick) / TICKS_A_SECOND,
  ];
}

export class InfluenceBoard {
  private readonly tex: WebGLTexture;
  private readonly data: Float32Array;
  private readonly width = getPaletteSize();
  private list: Shown[] = [];
  private stale = false;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly lands: Lands,
  ) {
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
      // Only the first list counts: at the end it is what came back.
      const rising =
        was.rising ??
        (visual.kind === "guerrilla" && visual.tiles !== null
          ? risingOf(visual.tiles, this.lands.mapW, visual.id)
          : null);
      return { ...was, visual, from, to, rising };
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
    if (country === 0) return false;
    return (
      (x >= STRIDE && ownerAt(x - STRIDE, y) === country) ||
      (x + STRIDE < mapW && ownerAt(x + STRIDE, y) === country) ||
      (y >= STRIDE && ownerAt(x, y - STRIDE) === country) ||
      (y + STRIDE < mapH && ownerAt(x, y + STRIDE) === country)
    );
  }

  /** Finds the land of the countries that are now under something. */
  private measure(fresh: readonly InfluenceVisual[]): Map<number, Shown> {
    const found = new Map<number, Shown>();
    if (fresh.length === 0) return found;
    const { mapW, mapH } = this.lands;
    const areas = new Map<number, Area>();
    for (const v of fresh) {
      const none = { minX: mapW, minY: mapH, maxX: 0, maxY: 0 };
      areas.set(v.target, none);
    }
    const land = this.landOf(areas);
    each(areas, land, (area, x, y) => {
      area.minX = Math.min(area.minX, x);
      area.minY = Math.min(area.minY, y);
      area.maxX = Math.max(area.maxX, x);
      area.maxY = Math.max(area.maxY, y);
    });
    const hearts = new Map<number, Shown[]>();
    for (const visual of fresh) {
      const seen = areas.get(visual.target)!;
      const { tile } = visual;
      const x = tile === null ? (seen.minX + seen.maxX) / 2 : tile % mapW;
      const y =
        tile === null ? (seen.minY + seen.maxY) / 2 : Math.floor(tile / mapW);
      const area = {
        minX: seen.minX - STRIDE,
        minY: seen.minY - STRIDE,
        maxX: seen.maxX + STRIDE,
        maxY: seen.maxY + STRIDE,
      };
      const place = { area, x, y, reach: 1, near: false, rising: null };
      const shown = { visual, from: 0, to: 0, ...place };
      found.set(visual.id, shown);
      const same = hearts.get(visual.target);
      if (same === undefined) hearts.set(visual.target, [shown]);
      else same.push(shown);
    }
    const me = this.lands.me();
    each(hearts, land, (all, x, y) => {
      const near = all[0].near || this.touches(me, x, y);
      for (const s of all) {
        s.near = near;
        s.reach = Math.max(s.reach, Math.hypot(x - s.x, y - s.y));
      }
    });
    return found;
  }

  /** Places over the land of these countries: whose, x, y, whose, x, y... */
  private landOf(countries: ReadonlyMap<number, unknown>): number[] {
    const { mapW, mapH, ownerAt } = this.lands;
    const wanted = new Uint8Array(this.width);
    for (const country of countries.keys()) wanted[country] = 1;
    const land: number[] = [];
    for (let y = 0; y < mapH; y += STRIDE) {
      for (let x = 0; x < mapW; x += STRIDE) {
        const owner = ownerAt(x, y);
        if (wanted[owner] === 1) land.push(owner, x, y);
      }
    }
    return land;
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

function each<T>(
  of: ReadonlyMap<number, T>,
  land: readonly number[],
  look: (of: T, x: number, y: number) => void,
): void {
  for (let i = 0; i < land.length; i += 3) {
    look(of.get(land[i])!, land[i + 1], land[i + 2]);
  }
}
