/**
 * Influences — what the influences leave standing on the map: the boom before
 * each port under embargo and the goods that pile up behind it, barriers on
 * its runways; the camps of the mercenaries on the land they took; the
 * hideouts and the barricades of a guerrilla. It comes with the influence and
 * goes with it. The pictures are
 * scripts/sovnation/place_influence.py's.
 */

import { MERCENARY_NOTICE_TICKS } from "@sovnation/engine-lib/game/InfluenceRules";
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
const LEAST = {
  ...{ drum: 1.5, cork: 2.4, heap: 1.9, barrier: 1.7 },
  ...{ camp: 1.6, barricade: 1.6, hideout: 2.2 },
};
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

/** The camps of the mercenaries, one after the other as they gain ground:
 *  pictures, and how far from the first of them each stands (its pixels). */
const CAMPS: readonly (readonly (readonly [string, number, number])[])[] = [
  [
    ["greytents", 0, 0],
    ["greytents", 17, 6],
    ["greytruck", -14, 9],
  ],
  [
    ["greytruck", 0, 0],
    ["greypost", 13, 4],
  ],
  [
    ["greytents", 0, 0],
    ["greytruck", 15, 7],
  ],
  [["greypost", 0, 0]],
  [["greytents", 0, 0]],
];
/** Tiles between two camps, from the landing to the last, and from a camp to
 *  the border. */
const CAMPS_APART = 12;
const CAMPS_REACH = 46;
const CAMP_INSIDE = 2;
/** Camps standing at once, and places looked at for one more. */
const CAMPS_MOST = 7;
const CAMPS_TRIED = 90;
/** Seconds after they were hired when mercenaries land. */
const LANDED = MERCENARY_NOTICE_TICKS / 10;
/** Seconds from the first tent struck to the last. */
const STRUCK_IN = 4;

/** Seconds from the first hideout that opens to the last, and from there to
 *  the barricade before it. */
const RISEN_IN = 9;
const BARRED_AFTER = 2.5;
/** How far from its place each may stand, tiles, and seconds between two
 *  looks for one that found no room. */
const LAIR_REACH = 5;
const LAIR_AGAIN = 5;

/** Spots round one, nearest first. */
const AROUND: readonly (readonly [number, number])[] = (() => {
  const out: [number, number][] = [];
  const r = LAIR_REACH;
  for (let y = -r; y <= r; y++) {
    for (let x = -r; x <= r; x++) if (Math.hypot(x, y) <= r) out.push([x, y]);
  }
  return out.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
})();

/** What one hideout of a guerrilla has put up. */
interface Lair {
  hole: Bundle | null;
  barricade: Bundle | null;
  retry: number;
}

interface Camp {
  x: number;
  y: number;
  bundle: Bundle;
}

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
  private readonly camps = new Map<number, Camp[]>();
  private readonly lairs = new Map<number, Lair[]>();
  /** How old an army of mercenaries was when its first camp was seen. */
  private readonly seenAt = new Map<number, number>();
  private lookedAt = -Infinity;

  constructor(
    private readonly at: Terrain,
    private readonly now: () => number,
    private readonly longAgo: number,
  ) {}

  /** All of them, each time. */
  update(list: readonly Shown[]): void {
    this.list = list;
    const all = [this.closed, this.camps, this.lairs];
    const left = new Set(all.flatMap((known) => [...known.keys()]));
    for (const s of list) left.delete(s.visual.id);
    for (const id of left) this.leave(id);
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
      const { id, kind } = s.visual;
      if (seconds >= s.to) this.leave(id);
      else if (seconds < s.from) continue;
      else if (kind === "embargo") this.close(s, seconds - s.from);
      else if (kind === "mercenaries") this.encamp(s, seconds - s.from);
      else if (kind === "guerrilla") this.rise(s, seconds - s.from);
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
      } else if (site.type === "Airport" && visual.progress > 0) {
        // With an oil well at work its planes still fly: nothing bars them.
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

  private leave(id: number): void {
    for (const port of this.closed.get(id)?.values() ?? []) this.open(port);
    this.closed.delete(id);
    for (const { x, y, bundle } of this.camps.get(id) ?? []) {
      this.at.clear(bundle, this.now() + STRUCK_IN * dice(x, y));
    }
    this.camps.delete(id);
    this.seenAt.delete(id);
    for (const { hole, barricade } of this.lairs.get(id) ?? []) {
      for (const b of [barricade, hole]) {
        if (b === null) continue;
        const { x, y } = b.things[0];
        this.at.clear(b, this.now() + STRUCK_IN * dice(x, y));
      }
    }
    this.lairs.delete(id);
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

  // ----------------------------------------------------------- mercenaries

  /** One more camp when there is room for it; none on land they lost. */
  private encamp({ visual, x, y }: Shown, age: number): void {
    const { id, other } = visual;
    if (other === 0) return;
    const camps = this.camps.get(id) ?? [];
    const kept = camps.filter((c) => {
      if (this.at.land.ownerAt(c.x, c.y) === other) return true;
      this.at.clear(c.bundle, this.now());
      return false;
    });
    if (kept.length < CAMPS_MOST) {
      const camp = this.campNear(Math.floor(x), Math.floor(y), kept, visual);
      if (camp !== null) {
        // Those of an army that was there before anybody looked just stand.
        const seen = this.seenAt.get(id) ?? age;
        this.seenAt.set(id, seen);
        const old = seen > LANDED + OLD && age < seen + CAMPS_MOST;
        this.at.put(camp.bundle, old ? this.longAgo : this.now());
        kept.push(camp);
      }
    }
    this.camps.set(id, kept);
  }

  private campNear(
    x0: number,
    y0: number,
    camps: readonly Camp[],
    { id, other }: Shown["visual"],
  ): Camp | null {
    for (let n = 0; n < CAMPS_TRIED; n++) {
      // Round and round, further out each time, never on the same spots.
      const far = CAMPS_REACH * Math.sqrt(n / CAMPS_TRIED);
      const turn = n * 2.4 + dice(id, 11) * 6;
      const x = Math.round(x0 + Math.cos(turn) * far);
      const y = Math.round(y0 + Math.sin(turn) * far * 0.8);
      if (camps.some((c) => Math.hypot(c.x - x, c.y - y) < CAMPS_APART)) {
        continue;
      }
      const r = CAMP_INSIDE;
      const held = [
        [0, 0],
        [r, 0],
        [-r, 0],
        [0, r],
        [0, -r],
      ].every(([i, j]) => this.at.land.ownerAt(x + i, y + j) === other);
      if (!held) continue;
      const bundle = this.campAt(x, y, camps.length, other);
      if (bundle !== null) return { x, y, bundle };
    }
    return null;
  }

  private campAt(x: number, y: number, nth: number, owner: number) {
    const { land, claims } = this.at;
    const b = bundleOf(-203);
    for (const [name, i, j] of CAMPS[nth % CAMPS.length]) {
      const p = picture(name);
      const [w, d] = p.plot;
      const px = x * PX + 4 + i;
      const py = y * PX + 6 + j;
      const r = { x: px - w / 2, y: py - d, w, h: d };
      if (!solid(land, r, owner) || !claims.free(r)) {
        // Without its first piece it is no camp.
        if (b.things.length === 0) return null;
        continue;
      }
      b.things.push(this.thing(p, px, py, x * 7 + y + i, LEAST.camp));
      b.claims.push({ ...r, held: Held.Part, bundle: b });
    }
    return b;
  }

  // ------------------------------------------------------------- guerrilla

  /** Its hideouts open one after the other, each with its barricade. */
  private rise({ visual, rising }: Shown, age: number): void {
    if (rising === null) return;
    const { id, target } = visual;
    const { hideouts } = rising;
    let lairs = this.lairs.get(id);
    if (lairs === undefined) {
      lairs = hideouts.map(() => ({ hole: null, barricade: null, retry: 0 }));
      this.lairs.set(id, lairs);
    }
    lairs.forEach((lair, i) => {
      const { x, y, lost } = hideouts[i];
      if (lost) {
        // Soldiers chased them off: they leave the place at once.
        for (const b of [lair.barricade, lair.hole]) {
          if (b !== null) this.at.clear(b, this.now());
        }
        lair.hole = lair.barricade = null;
        lair.retry = Infinity;
        return;
      }
      const opens = (RISEN_IN * (i + 0.6 * dice(x, y))) / hideouts.length;
      const bars = opens + BARRED_AFTER;
      if (age < lair.retry) return;
      if (lair.hole === null && age >= opens) {
        lair.hole = this.put("hideout", x, y, target, LEAST.hideout);
        if (lair.hole !== null) this.at.put(lair.hole, this.born(age, opens));
        else lair.retry = age + LAIR_AGAIN;
      } else if (lair.barricade === null && age >= bars) {
        const b = this.put("barricade", x, y + 2, target, LEAST.barricade);
        if (b !== null) this.at.put(b, this.born(age, bars));
        else lair.retry = age + LAIR_AGAIN;
        lair.barricade = b;
      }
    });
  }

  /** One picture on the nearest free ground of that country. */
  private put(
    name: string,
    x: number,
    y: number,
    owner: number,
    least: number,
  ) {
    const { land, claims } = this.at;
    const p = picture(name);
    const [w, d] = p.plot;
    for (const [i, j] of AROUND) {
      const px = (x + i) * PX + 4;
      const py = (y + j) * PX + 6;
      const r = { x: px - w / 2, y: py - d, w, h: d };
      if (!solid(land, r, owner) || !claims.free(r)) continue;
      const b = bundleOf(-204);
      b.things.push(this.thing(p, px, py, x * 5 + y, least));
      b.claims.push({ ...r, held: Held.Part, bundle: b });
      return b;
    }
    return null;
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
