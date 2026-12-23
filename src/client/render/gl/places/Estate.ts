/**
 * Estate — any building of the game but a city, with all that belongs to it:
 * an airport and its runway, a port and its piers, a farm and its fields.
 * The building itself stands where the player put it; its parts (Works.ts)
 * take the free ground nearest to it, and go without when there is none.
 */

import { Dice, dice } from "./Dice";
import { material } from "./Paints";
import { type Picture, picture, PX } from "./PlaceAtlas";
import {
  type Bundle,
  bundleOf,
  Dress,
  Ground,
  grown,
  Held,
  isLandmark,
  type Land,
  type Patch,
  type Place,
  type Rank,
  type Rect,
  type Site,
  type Spot,
  type Stage,
  State,
  solid,
  spotOf,
  type Thing,
} from "./Plan";
import { raiseBehindWorks } from "./Scaffold";
import { stageOf } from "./Stages";
import { type Road, type Style, STYLES } from "./Styles";
import { roadOf } from "./Town";
import { ACRES, type Part, partsOf, WORKS } from "./Works";

/** From how close each is worth drawing, screen pixels a tile. */
const LEAST = { main: 1.3, land: 1.5, long: 1.5, part: 2.2, small: 3 };
/** Clear ground kept along a border, pixels. */
const BORDER = 3;
/** A part that found no room looks again after this long, seconds. */
const PATIENCE = 40;
/** Places a part tries, on a spiral out from the building. */
const TRIES = 70;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

const WAYS: Readonly<Record<"tar" | "track", Road>> = {
  tar: ["asphalt", 1, Dress.Plain],
  track: ["soil", 3, Dress.Ruts],
};

const RUNWAY_WIDE = 7;
/** A runway's patch goes that much further than its two ends, pixels. */
export const STRIP_PAD = 6;
const RUNWAYS = [108, 88, 70, 54];
/** The bearings a runway tries, from the one its seed picks. */
const BEARINGS = [0, 0.3, -0.3, 0.62, -0.62, 1.05, -1.05, Math.PI / 2];
/** Fields run on a little past the reach of their farm (ground.frag.glsl). */
export const HEM = 24;
const PIERS = [36, 30, 24];
const PIER_WIDE = 6;
const COMPASS = [
  [0, 1],
  [1, 0],
  [-1, 0],
  [0, -1],
] as const;

interface Slot {
  part: Part;
  seed: number;
  built: Bundle | null;
  notBefore: number;
}

export class Estate implements Place {
  private readonly spot: Spot;
  private readonly style: Style;
  private readonly styleId: number;
  private readonly seed: number;
  private readonly slots: Slot[] = [];
  private main: Bundle | null = null;
  private mainLooks = "";
  /** The stage its building is at, 0 before it is finished. */
  private stands = 0;
  works: Bundle | null = null;
  /** What a building larger than its core goes over. It holds that ground
   *  alone: a bomb or a neighbour that takes some of it leaves the building. */
  private hem: Bundle | null = null;
  private acres: Bundle | null = null;
  private acresLooks = "";
  private owner = 0;
  wanting = false;

  constructor(
    private site: Site,
    private readonly stage: Stage,
    /** Holds what the building itself stands on. */
    private readonly ground: Bundle,
  ) {
    this.styleId = stage.land.styleAt(site.x, site.y);
    this.style = STYLES[this.styleId];
    this.spot = spotOf(stage.land, site);
    this.seed = Math.floor(dice(site.x, site.y, 5) * 0xffff);
    this.owner = site.owner;
  }

  tend(site: Site, _rank: Rank, now: number): void {
    this.site = site;
    this.build();
    this.till();
    this.wanting = false;
    if (site.rising) return;
    if (this.owner !== site.owner) {
      // What floats flies its country's colours.
      this.owner = site.owner;
      for (const slot of this.slots) {
        if (slot.built?.things.some((t) => t.afloat !== 0)) {
          this.stage.raze(slot.built, 0);
        }
      }
    }
    const parts = partsOf(site.type, site.level, this.style);
    for (let i = this.slots.length; i < parts.length; i++) {
      this.slots.push({
        part: parts[i],
        seed: Math.floor(dice(this.seed, i, 3) * 0xffff),
        built: null,
        notBefore: 0,
      });
    }
    let order = 0;
    this.slots.forEach((slot, i) => {
      if (slot.built !== null && !slot.built.standing) slot.built = null;
      if (i >= parts.length) {
        if (slot.built !== null) this.stage.raze(slot.built, 0.1 * i);
        slot.built = null;
        return;
      }
      if (slot.built !== null) return;
      if (slot.notBefore > now) {
        this.wanting = true;
        return;
      }
      slot.built = this.place(slot);
      if (slot.built === null) {
        slot.notBefore = now + PATIENCE;
        this.wanting = true;
      } else this.stage.raise(slot.built, 0.3 + 0.25 * order++);
    });
  }

  homes(): Iterable<Bundle> {
    return [];
  }

  get core(): Bundle | null {
    return this.main?.standing ? this.main : null;
  }

  bundles(): Bundle[] {
    const { main, hem, acres, slots } = this;
    const all = [main, hem, acres, ...slots.map((s) => s.built)];
    return all.filter((b): b is Bundle => b !== null && b.standing);
  }

  // ----------------------------------------------------------- the building

  private build(): void {
    const { site, spot, seed } = this;
    const work = WORKS[site.type];
    const name = site.rising ? "works" : work.main(site.level, this.style);
    const p = picture(name);
    const south = site.rising ? 0 : (work.onRails?.(site.level) ?? 0);
    const y = spot.y + south;
    const rails = work.onRails !== undefined;
    if (name === this.mainLooks && this.main?.standing) {
      if (this.hem?.standing === false) this.widen(p, y, rails);
      return;
    }
    const had = this.main;
    if (had !== null) this.stage.raze(had, 0);
    if (this.works !== null) this.stage.hurry(this.works);
    this.works = null;
    const b = bundleOf(site.id, true);
    const main = this.thing(p, spot.x, y, seed, LEAST.main);
    b.things.push(south > 0 ? { ...main, station: true } : main);
    const foot = this.widen(p, y, rails);
    b.patches.push(
      this.patch(grown(foot, 1), Ground.Plaza, work.floor, LEAST.main),
    );
    this.main = b;
    this.mainLooks = name;
    const { stands } = this;
    this.stands = site.rising ? 0 : stageOf(site.level);
    if (had === null || stands === 0 || this.stands <= stands) {
      this.stage.raise(b, had === null ? 0 : 0.35);
    } else {
      this.works = raiseBehindWorks(this.stage, b, stageOf(site.level));
    }
  }

  /** What an enlarged building stands on, its core and what it goes over: it
   *  clears that of anything that is not another building. `y`: its south
   *  edge. */
  private widen({ plot: [w, d] }: Picture, y: number, rails: boolean): Rect {
    const { claims, land } = this.stage;
    const { site } = this;
    const { core, x } = this.spot;
    if (this.hem !== null) this.stage.raze(this.hem, 0);
    this.hem = null;
    const foot = { x: x - w / 2, y: y - d, w, h: d };
    const left = Math.min(core.x, foot.x);
    const top = Math.min(core.y, foot.y);
    const all = {
      x: left,
      y: top,
      w: Math.max(core.x + core.w, foot.x + w) - left,
      h: Math.max(core.y + core.h, foot.y + d) - top,
    };
    if (all.w <= core.w && all.h <= core.h) return core;
    for (const { held, hem, bundle } of claims.hits(all)) {
      // Two large ones side by side share what is between them.
      if (held === Held.Core || held === Held.Street || hem === true) continue;
      if (!bundle.standing) continue;
      this.stage.raze(bundle, 0);
      if (bundle.site !== site.id) this.stage.again(bundle.site, 1);
    }
    const b = bundleOf(site.id);
    b.claims.push({ ...all, held: Held.Part, hem: true, bundle: b });
    this.stage.raise(b, 0);
    this.hem = b;
    // By the water, a border or tracks, the ground is not all its own.
    return solid(land, all, site.owner, rails) ? all : core;
  }

  /** The fields and woods it works, whoever's they are now. */
  private till(): void {
    const { site, spot } = this;
    const acres = ACRES[site.type];
    if (acres === undefined) return;
    const looks = site.rising ? "" : `${site.level}|${site.owner}`;
    if (looks === this.acresLooks && (this.acres?.standing ?? true)) return;
    if (this.acres !== null) this.stage.raze(this.acres, 0);
    this.acres = null;
    this.acresLooks = looks;
    if (site.rising) return;
    const level = Math.max(1, site.level);
    const reach = PX * (acres.reach + acres.grows * (Math.sqrt(level) - 1));
    const b = bundleOf(site.id);
    b.patches.push({
      ...this.patch(
        grown({ x: spot.x, y: spot.y - 6, w: 0, h: 0 }, reach + HEM),
        acres.crops,
        "crop",
        LEAST.land,
      ),
      dress: this.style.farms.lay,
      only: site.owner,
    });
    this.stage.raise(b, 0);
    this.acres = b;
  }

  // -------------------------------------------------------------- its parts

  private place({ part, seed }: Slot): Bundle | null {
    switch (part.how) {
      case "stand":
        for (const row of part.rows) {
          const b = this.stand(row.map(picture), part.yard, part.way, seed);
          if (b !== null) return b;
        }
        return null;
      case "orchard":
        return this.orchard(seed);
      case "runway":
        return this.runway(seed);
      case "pier":
        return this.pier(part.ship, seed);
      case "moored":
        return this.moored(picture(part.name), seed);
      case "ashore":
        return this.ashore(picture(part.name), seed);
    }
  }

  /** The nearest free piece of its own land, `w` by `h`; `tall`: its roofs. */
  private room(w: number, h: number, tall: number, seed: number): Rect | null {
    const { core } = this.spot;
    const cx = core.x + core.w / 2;
    const cy = core.y + core.h / 2;
    const turn = dice(seed, 1) * Math.PI * 2;
    for (let i = 0; i < TRIES; i++) {
      const out = 2 + i * 0.8;
      const a = turn + i * GOLDEN;
      const r = {
        x: Math.round(cx + Math.cos(a) * (core.w / 2 + w / 2 + out) - w / 2),
        y: Math.round(cy + Math.sin(a) * (core.h / 2 + h / 2 + out) - h / 2),
        w,
        h,
      };
      if (this.free(r, tall)) return r;
    }
    return null;
  }

  private free(r: Rect, tall: number): boolean {
    const { land, claims } = this.stage;
    if (!solid(land, grown(r, BORDER), this.site.owner)) return false;
    if (!claims.free(grown(r, 1))) return false;
    // Nothing tall may stand before what matters.
    const roofs = { x: r.x, y: r.y - tall, w: r.w, h: tall };
    return tall < 4 || !claims.hits(roofs).some((c) => c.held === Held.Core);
  }

  private stand(
    row: readonly Picture[],
    yard: string,
    way: "tar" | "track" | null,
    seed: number,
  ): Bundle | null {
    const gap = 2;
    const w = row.reduce((sum, p) => sum + p.plot[0] + gap, -gap);
    const d = Math.max(...row.map((p) => p.plot[1]));
    const rise = Math.max(...row.map((p) => p.rise));
    const low = Math.min(rise, 5);
    const r = this.room(w, d + low, rise - low, seed);
    if (r === null) return null;
    const b = bundleOf(this.site.id);
    let x = r.x;
    row.forEach((p, i) => {
      const [pw] = p.plot;
      // Never quite in line.
      const y = r.y + r.h - (i % 2 === 0 ? 0 : Math.min(2, d - p.plot[1] + 1));
      b.things.push(this.thing(p, x + pw / 2, y, seed + i * 37, leastOf(p)));
      x += pw + gap;
    });
    b.patches.push(
      this.patch(
        grown({ x: r.x, y: r.y + low, w, h: d }, 5),
        Ground.Yard,
        yard,
        LEAST.part,
      ),
    );
    b.claims.push({ ...grown(r, 1), held: Held.Part, bundle: b });
    if (way !== null) this.join(b, r, WAYS[way]);
    return b;
  }

  /** A way from the building to one of its parts, if nothing is between. */
  private join(b: Bundle, r: Rect, way: Road): void {
    const { claims, land } = this.stage;
    const { core } = this.spot;
    const to = nearestIn(core, r.x + r.w / 2, r.y + r.h / 2);
    const from = nearestIn(r, to.x, to.y);
    const far = Math.hypot(to.x - from.x, to.y - from.y);
    if (far < 5) return;
    const n = Math.ceil(far / 4);
    for (let i = 1; i < n; i++) {
      const x = from.x + ((to.x - from.x) * i) / n;
      const y = from.y + ((to.y - from.y) * i) / n;
      const step = { x: x - 1.5, y: y - 1.5, w: 3, h: 3 };
      if (!solid(land, step, 0, true)) return;
      for (const c of claims.hits(step)) {
        if (c.bundle === this.ground || c.bundle === this.hem) continue;
        if (c.held === Held.Wild) continue;
        if (c.held !== Held.Street && !isLandmark(c)) return;
      }
    }
    const road = roadOf(b.site, from, to, way, this.styleId, LEAST.part);
    b.patches.push(...road.patches);
    for (const c of road.claims) b.claims.push({ ...c, bundle: b });
  }

  private orchard(seed: number): Bundle | null {
    const { trees } = this.style;
    const tree = picture(trees[seed % trees.length]);
    const across = Math.max(6, tree.plot[0] + 2);
    const down = 6;
    for (const [columns, rows] of [
      [4, 3],
      [3, 3],
      [3, 2],
    ]) {
      const [w, h] = [columns * across, rows * down];
      const r = this.room(w, h, 0, seed);
      if (r === null) continue;
      const b = bundleOf(this.site.id);
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < columns; x++) {
          if (dice(seed, x, y) < 0.08) continue;
          const at = r.x + (x + 0.5) * across + (y % 2) * 1.5 - 0.75;
          b.things.push(
            this.thing(tree, at, r.y + (y + 1) * down, seed + x, LEAST.small),
          );
        }
      }
      b.patches.push(
        this.patch(grown(r, 4), Ground.Yard, this.style.yard, LEAST.part),
      );
      b.claims.push({ ...grown(r, 1), held: Held.Part, bundle: b });
      return b;
    }
    return null;
  }

  private runway(seed: number): Bundle | null {
    // Behind the building, its roofs count too.
    const { x: left, y: top, w, h } = this.spot.core;
    const core = { x: left, y: top - 12, w, h: h + 12 };
    const cx = core.x + core.w / 2;
    const cy = core.y + core.h / 2;
    const { claims, land } = this.stage;
    const turn = seed % BEARINGS.length;
    const side = seed & 16 ? 1 : -1;
    for (const long of RUNWAYS) {
      for (let k = 0; k < BEARINGS.length; k++) {
        const a = BEARINGS[(turn + k) % BEARINGS.length];
        const [ux, uy] = [Math.cos(a), Math.sin(a)];
        // Clear of the building's core at any bearing.
        const by =
          (Math.abs(uy) * core.w + Math.abs(ux) * core.h) / 2 + RUNWAY_WIDE;
        for (const off of [by, -by, by + 14, -by - 14]) {
          for (const slide of [0, 14, -14, 28, -28]) {
            const mx = cx - uy * off * side + ux * slide;
            const my = cy + ux * off * side + uy * slide;
            const strip = pieces(mx, my, ux, uy, long, RUNWAY_WIDE + 1);
            const fits = strip.every(
              (r) =>
                solid(land, grown(r, 2), this.site.owner) && claims.free(r),
            );
            if (!fits) continue;
            const b = bundleOf(this.site.id);
            const p = { x: mx - (ux * long) / 2, y: my - (uy * long) / 2 };
            const q = { x: mx + (ux * long) / 2, y: my + (uy * long) / 2 };
            b.patches.push(this.strip(p, q));
            for (const r of strip) {
              b.claims.push({ ...r, held: Held.Part, bundle: b });
            }
            // The taxiway.
            const door = nearestIn(this.spot.core, mx, my);
            const t = Math.max(
              -long / 2 + 8,
              Math.min(long / 2 - 8, (door.x - mx) * ux + (door.y - my) * uy),
            );
            const onto = { x: mx + ux * t, y: my + uy * t };
            const taxi = roadOf(
              b.site,
              door,
              onto,
              ["asphalt", 2, Dress.Plain],
              this.styleId,
              LEAST.long,
            );
            b.patches.unshift(...taxi.patches);
            return b;
          }
        }
      }
    }
    return null;
  }

  private strip(p: { x: number; y: number }, q: { x: number; y: number }) {
    const rect = {
      x: Math.min(p.x, q.x) - STRIP_PAD,
      y: Math.min(p.y, q.y) - STRIP_PAD,
      w: Math.abs(p.x - q.x) + 2 * STRIP_PAD,
      h: Math.abs(p.y - q.y) + 2 * STRIP_PAD,
    };
    const falls = p.x < q.x === p.y < q.y;
    return {
      ...this.patch(
        rect,
        falls ? Ground.Runway : Ground.RunwayUp,
        "asphalt",
        LEAST.long,
      ),
      wide: RUNWAY_WIDE,
    };
  }

  // -------------------------------------------------------------- the water

  /** A pier straight out from the nearest shore, a ship at its side. */
  private pier(ship: string | null, seed: number): Bundle | null {
    const { land, claims } = this.stage;
    const { site } = this;
    const boat = ship === null ? null : picture(ship);
    for (const long of PIERS) {
      for (const [dx, dy] of AROUND) {
        const tx = site.x + dx;
        const ty = site.y + dy;
        if (!land.isLand(tx, ty) || land.ownerAt(tx, ty) !== site.owner) {
          continue;
        }
        for (const [ux, uy] of COMPASS) {
          if (land.isLand(tx + ux, ty + uy)) continue;
          const x = tx * PX;
          const y = ty * PX;
          const r =
            uy === 0
              ? { x: ux > 0 ? x : x + PX - long, y, w: long, h: PIER_WIDE }
              : { x, y: uy > 0 ? y : y + PX - long, w: PIER_WIDE, h: long };
          const over = {
            x: ux > 0 ? r.x + PX : r.x,
            y: uy > 0 ? r.y + PX : r.y,
            w: r.w - Math.abs(ux) * PX,
            h: r.h - Math.abs(uy) * PX,
          };
          if (!wet(land, over) || !claims.free(grown(r, 1))) continue;
          const b = bundleOf(site.id);
          b.patches.push(this.patch(r, Ground.Pier, "wood", LEAST.long));
          b.claims.push({ ...r, held: Held.Part, bundle: b });
          if (boat !== null) this.berth(b, r, boat, uy !== 0, seed);
          return b;
        }
      }
    }
    return null;
  }

  private berth(b: Bundle, r: Rect, p: Picture, down: boolean, seed: number) {
    const [w, d] = p.plot;
    const side = seed & 1 ? 1 : -1;
    for (const s of [side, -side]) {
      const x = down
        ? r.x + r.w / 2 + s * (r.w / 2 + w / 2 + 1)
        : r.x + r.w / 2;
      const y = down ? r.y + r.h - 6 : s > 0 ? r.y + r.h + d + 1 : r.y - 1;
      const hull = { x: x - w / 2, y: y - d, w, h: d };
      if (!wet(this.stage.land, hull)) continue;
      if (!this.stage.claims.free(hull)) continue;
      b.things.push(this.ship(p, x, y, seed));
      b.claims.push({ ...hull, held: Held.Part, bundle: b });
      return;
    }
  }

  private moored(p: Picture, seed: number): Bundle | null {
    const [w, d] = p.plot;
    const { land, claims } = this.stage;
    const start = seed % 40;
    for (let i = start; i < AROUND.length; i++) {
      const x = (this.site.x + AROUND[i][0]) * PX;
      const y = (this.site.y + AROUND[i][1]) * PX;
      const hull = { x: x - w / 2, y: y - d, w, h: d };
      if (!wet(land, grown(hull, 2)) || !claims.free(grown(hull, 3))) continue;
      const b = bundleOf(this.site.id);
      b.things.push(this.ship(p, x, y, seed));
      b.claims.push({ ...hull, held: Held.Part, bundle: b });
      return b;
    }
    return null;
  }

  private ashore(p: Picture, seed: number): Bundle | null {
    const [w, d] = p.plot;
    const { land } = this.stage;
    // The farther points of the coast first.
    for (let i = AROUND.length - 1 - (seed % 60); i > 60; i--) {
      const tx = this.site.x + AROUND[i][0];
      const ty = this.site.y + AROUND[i][1];
      if (!land.isLand(tx, ty)) continue;
      if (!COMPASS.some(([ux, uy]) => !land.isLand(tx + 2 * ux, ty + 2 * uy))) {
        continue;
      }
      const x = tx * PX + PX / 2;
      const y = ty * PX + PX;
      const r = { x: x - w / 2, y: y - d, w, h: d };
      if (!solid(land, r, this.site.owner)) continue;
      if (!this.stage.claims.free(r)) continue;
      const b = bundleOf(this.site.id);
      b.things.push(this.thing(p, x, y, seed, LEAST.part));
      b.patches.push(this.patch(grown(r, 4), Ground.Yard, "grass", LEAST.part));
      b.claims.push({ ...r, held: Held.Part, bundle: b });
      return b;
    }
    return null;
  }

  // -------------------------------------------------------------- the pieces

  private ship(p: Picture, x: number, y: number, seed: number): Thing {
    return { ...this.thing(p, x, y, seed, LEAST.part), afloat: this.owner };
  }

  private thing(
    p: Picture,
    x: number,
    y: number,
    seed: number,
    least: number,
  ): Thing {
    return {
      picture: p,
      x: Math.round(x),
      y: Math.round(y),
      seed: seed & 255,
      style: this.styleId,
      least,
      afloat: 0,
      state: State.Well,
      born: 0,
      gone: 0,
    };
  }

  private patch(r: Rect, kind: Ground, of: string, least: number): Patch {
    return {
      ...r,
      kind,
      material: material(of),
      wide: 0,
      dress: Dress.Plain,
      only: 0,
      seed: this.seed,
      style: this.styleId,
      least,
      born: 0,
      gone: 0,
    };
  }
}

function leastOf(p: Picture): number {
  return p.rise >= 7 || p.plot[0] >= 13 ? LEAST.part : LEAST.small;
}

/** The point of `r` nearest to another. */
function nearestIn(r: Rect, x: number, y: number) {
  return {
    x: Math.max(r.x, Math.min(r.x + r.w, x)),
    y: Math.max(r.y, Math.min(r.y + r.h, y)),
  };
}

/** The squares a strip of land goes through, `wide` across. */
function pieces(
  mx: number,
  my: number,
  ux: number,
  uy: number,
  long: number,
  wide: number,
): Rect[] {
  const n = Math.ceil(long / 7);
  return Array.from({ length: n }, (_, i) => {
    const t = ((i + 0.5) / n - 0.5) * long;
    return {
      x: mx + ux * t - wide / 2,
      y: my + uy * t - wide / 2,
      w: wide,
      h: wide,
    };
  });
}

function wet(land: Land, r: Rect): boolean {
  const x1 = Math.floor((r.x + r.w - 0.01) / PX);
  const y1 = Math.floor((r.y + r.h - 0.01) / PX);
  for (let y = Math.floor(r.y / PX); y <= y1; y++) {
    for (let x = Math.floor(r.x / PX); x <= x1; x++) {
      if (land.isLand(x, y)) return false;
    }
  }
  return true;
}

/** The tiles round a building, nearest first, a little shuffled. */
const AROUND: readonly (readonly [number, number])[] = (() => {
  const roll = new Dice(77, 5);
  const out: [number, number, number][] = [];
  for (let y = -13; y <= 13; y++) {
    for (let x = -13; x <= 13; x++) {
      const d = Math.hypot(x, y);
      if (d <= 13) out.push([x, y, d + roll.next() * 2]);
    }
  }
  return out.sort((a, b) => a[2] - b[2]).map(([x, y]) => [x, y] as const);
})();
