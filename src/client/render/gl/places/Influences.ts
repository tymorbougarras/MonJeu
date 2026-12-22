/**
 * Influences — what the influences leave standing on the map: the boom before
 * each port under embargo and the goods that pile up behind it, barriers on
 * its runways. It comes with the influence and goes with it. The pictures are
 * scripts/sovnation/place_influence.py's.
 */

import { boomAt, type Float, LAID_IN, TAKEN_UP_IN } from "../influence/boom";
import type { Shown } from "../influence/InfluenceBoard";
import { dice } from "./Dice";
import { PLAIN_STYLE } from "./Paints";
import { type Picture, PX, picture } from "./PlaceAtlas";
import {
  type Bundle,
  bundleOf,
  Ground,
  Held,
  type Place,
  type Site,
  type Stage,
  State,
  solid,
  spotOf,
  type Thing,
} from "./Plan";

/** What it asks the map of the places (PlaceMap). */
export interface Terrain extends Pick<Stage, "land" | "claims"> {
  put(bundle: Bundle, born: number): void;
  clear(bundle: Bundle, gone: number): void;
  /** Every building of the game, and what it made of its surroundings. */
  sites(): Iterable<{ site: Site; place: Place | null }>;
}

/** Shown from these zooms on. */
const LEAST = { drum: 1.5, cork: 2.4, heap: 1.9, barrier: 1.7 };
/** Seconds between two looks at which ports a country has. */
const LOOK_EVERY = 1;
/** When the goods on the quay have grown to each of their three heaps. */
const HEAPS = [3, 14, 30] as const;
/** A port that lost its goods to something has them again after this. */
const AGAIN = 12;
/** The heaps go one after the other once ships sail again. */
const SHIPPED_IN = 5;
/** Taken on from a save, or from before the map was watched. */
const OLD = 4;
/** Tiles round a port where goods may be left, nearest first. */
const QUAY: readonly (readonly [number, number])[] = (() => {
  const out: [number, number][] = [];
  for (let y = -6; y <= 6; y++) {
    for (let x = -7; x <= 7; x++) {
      const d = Math.hypot(x, y);
      if (d >= 2.5 && d <= 7) out.push([x, y]);
    }
  }
  return out.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
})();

/** What stands before one port, or on one airport. */
interface Closed {
  boom: { bundle: Bundle; late: number }[];
  heap: Bundle | null;
  /** How many of HEAPS it has been given. */
  heaps: number;
  retry: number;
}

export class Influences {
  private list: readonly Shown[] = [];
  /** By influence, then by building. */
  private readonly closed = new Map<number, Map<number, Closed>>();
  private lookedAt = -Infinity;

  constructor(
    private readonly at: Terrain,
    private readonly now: () => number,
    private readonly longAgo: number,
  ) {}

  /** All of them, each time. */
  update(list: readonly Shown[]): void {
    this.list = list;
    const left = new Set(this.closed.keys());
    for (const s of list) left.delete(s.visual.id);
    for (const id of left) this.reopen(id);
    this.lookedAt = -Infinity;
  }

  /** `seconds` of the game. */
  tick(seconds: number): void {
    if (this.list.length === 0) return;
    if (seconds >= this.lookedAt && seconds < this.lookedAt + LOOK_EVERY) {
      return;
    }
    this.lookedAt = seconds;
    for (const s of this.list) {
      if (s.visual.kind !== "embargo") continue;
      if (seconds >= s.to) this.reopen(s.visual.id);
      else if (seconds >= s.from) this.close(s, seconds - s.from);
    }
  }

  // --------------------------------------------------------------- embargo

  private close({ visual }: Shown, age: number): void {
    let all = this.closed.get(visual.id);
    if (all === undefined) {
      all = new Map();
      this.closed.set(visual.id, all);
    }
    const seen = new Set<number>();
    for (const { site, place } of this.at.sites()) {
      if (site.owner !== visual.target || site.rising) continue;
      const known = all.get(site.id);
      if (site.type === "Port") {
        seen.add(site.id);
        const port = known ?? this.closePort(site, age);
        all.set(site.id, port);
        this.pile(site, port, age);
      } else if (site.type === "Airport") {
        seen.add(site.id);
        // Its runway is only laid once somebody looks there.
        if (known !== undefined || place === null) continue;
        const boom = this.barriers(site, place, age);
        if (boom.length === 0) continue;
        all.set(site.id, { boom, heap: null, heaps: 0, retry: 0 });
      }
    }
    // Lost to another, or destroyed.
    for (const [id, port] of all) {
      if (seen.has(id)) continue;
      this.open(port);
      all.delete(id);
    }
  }

  private closePort(site: Site, age: number): Closed {
    const floats = boomAt(this.at.land, site.x + 0.5, site.y + 0.5);
    const boom = floats.map((f, i) => {
      const b = this.float(f, site.id * 31 + i);
      this.at.put(b, this.born(age, f.late * LAID_IN));
      return { bundle: b, late: f.late };
    });
    return { boom, heap: null, heaps: 0, retry: 0 };
  }

  private float({ x, y, drum }: Float, seed: number): Bundle {
    const p = picture(drum ? "boomfloat" : "boomcork");
    const least = drum ? LEAST.drum : LEAST.cork;
    const b = bundleOf(-200);
    b.things.push({
      ...this.thing(p, x * PX, y * PX + 2, seed, least),
      wild: true,
    });
    return b;
  }

  /** The goods grow into the next heap when it is time. */
  private pile(site: Site, port: Closed, age: number): void {
    const due = HEAPS.filter((at) => age >= at + 3 * dice(site.id, 7)).length;
    if (port.heap !== null && !port.heap.standing) {
      port.heap = null;
      port.retry = age + AGAIN;
    }
    if (due === 0 || age < port.retry) return;
    if (port.heap !== null && port.heaps === due) return;
    const p = picture(["heap", "heap2", "heap3"][due - 1]);
    const was = port.heap?.things[0];
    const spot = was ?? this.quay(site, picture("heap3"));
    if (spot === null) {
      port.retry = age + AGAIN;
      return;
    }
    // On the same spot: what was there is part of it already.
    if (port.heap !== null) this.at.clear(port.heap, this.now() - 1);
    const b = bundleOf(-201);
    const [w, d] = p.plot;
    b.things.push(this.thing(p, spot.x, spot.y, site.id, LEAST.heap));
    const r = { x: spot.x - w / 2, y: spot.y - d, w, h: d };
    b.claims.push({ ...r, held: Held.Part, bundle: b });
    const grows = port.heap === null && age < HEAPS[due - 1] + 2 * OLD;
    this.at.put(b, grows ? this.now() : this.longAgo);
    port.heap = b;
    port.heaps = due;
  }

  /** Free ground by the water, the nearest there is. */
  private quay(site: Site, p: Picture): { x: number; y: number } | null {
    const { land, claims } = this.at;
    const spot = spotOf(land, site);
    const [w, d] = p.plot;
    let best: { x: number; y: number } | null = null;
    let least = Infinity;
    for (const [i, j] of QUAY) {
      const x = Math.round(spot.x + i * PX);
      const y = Math.round(spot.y - 4 + j * PX);
      const r = { x: x - w / 2, y: y - d, w, h: d };
      if (!solid(land, r, site.owner) || !claims.free(r)) continue;
      const tx = Math.floor(x / PX);
      const ty = Math.floor(y / PX);
      const dry = [2, 3, 4].findIndex(
        (n) =>
          !land.isLand(tx + n, ty) ||
          !land.isLand(tx - n, ty) ||
          !land.isLand(tx, ty + n) ||
          !land.isLand(tx, ty - n),
      );
      // By the water, and not hidden behind the port.
      const cost = Math.hypot(i, j) + (dry < 0 ? 5 : dry) + (j < 0 ? 2.5 : 0);
      if (cost < least) [best, least] = [{ x, y }, cost];
    }
    return best;
  }

  /** Two barriers across its runway. */
  private barriers(site: Site, place: Place, age: number): Closed["boom"] {
    const p = picture("trestle");
    for (const { patches } of place.bundles()) {
      const run = patches.find(
        (r) => r.kind === Ground.Runway || r.kind === Ground.RunwayUp,
      );
      if (run === undefined) continue;
      const falls = run.kind === Ground.Runway;
      return [0.3, 0.7].map((share, i) => {
        const x = run.x + run.w * share;
        const y = run.y + run.h * (falls ? share : 1 - share) + 2;
        const b = bundleOf(-202);
        b.things.push(this.thing(p, x, y, site.id + i, LEAST.barrier));
        this.at.put(b, this.born(age, 0.6 + i * 0.5));
        return { bundle: b, late: 0 };
      });
    }
    return [];
  }

  private reopen(id: number): void {
    for (const port of this.closed.get(id)?.values() ?? []) this.open(port);
    this.closed.delete(id);
  }

  private open({ boom, heap }: Closed): void {
    const now = this.now();
    for (const { bundle, late } of boom) {
      this.at.clear(bundle, now + late * TAKEN_UP_IN);
    }
    if (heap !== null) {
      this.at.clear(heap, now + 1 + SHIPPED_IN * dice(heap.things[0].x, 3));
    }
  }

  // ---------------------------------------------------------------- pieces

  /** When it goes up, `late` seconds after its influence began. */
  private born(age: number, late: number): number {
    return age > late + OLD
      ? this.longAgo
      : this.now() + Math.max(0, late - age);
  }

  private thing(
    p: Picture,
    x: number,
    y: number,
    seed: number,
    least: number,
  ): Thing {
    return {
      ...{ picture: p, x: Math.round(x), y: Math.round(y), least },
      seed: seed & 255,
      style: PLAIN_STYLE,
      afloat: 0,
      state: State.Well,
      born: 0,
      gone: 0,
    };
  }
}
