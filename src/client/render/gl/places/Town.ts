/**
 * Town — one city of the game as a living place. Its streets grow out of the
 * square, the way its part of the world lays them (Styles.ts), and its houses
 * line them, the nearest plots first. What was built stays: a town that grows
 * gets new plots at its edge and denser ones in its middle, one that shrinks
 * loses its last ones. It takes only free ground of its own country, never
 * closer than half a tile to a border.
 */

import { Dice, dice } from "./Dice";
import { material } from "./Paints";
import { type Picture, picture } from "./PlaceAtlas";
import {
  type Bundle,
  bundleOf,
  type Claim,
  Dress,
  Ground,
  grown,
  Held,
  isLandmark,
  overlap,
  type Patch,
  Paved,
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

/** From how close a picture is worth drawing, screen pixels a tile. */
const LEAST = {
  high: 1.2,
  heart: 1.4,
  tower: 1.6,
  flat: 2,
  row: 2.2,
  house: 2.4,
  tree: 3.4,
  ground: 1.8,
};
/** Clear ground kept along a border, pixels. */
const BORDER = 3;
/** A plot that was refused is asked for again after this long, seconds. */
const PATIENCE = 20;

interface Tip {
  x: number;
  y: number;
  way: number;
  /** Steps still to go. */
  left: number;
  deep: number;
  steps: number;
  far: number;
  /** Where it came from: it may touch that. */
  from: readonly Bundle[];
  ring: boolean;
  side: 1 | -1;
}

interface Plot {
  /** The middle of its street front, and the way out from the street. */
  x: number;
  y: number;
  nx: number;
  ny: number;
  far: number;
  seed: number;
  green: boolean;
  tier: number;
  built: Bundle | null;
  notBefore: number;
  /** What stood there was torn down... */
  lost: boolean;
  /** ...and it was a skyscraper: another will stand there, not elsewhere. */
  high: boolean;
}

export class Town implements Place {
  private readonly spot: Spot;
  private readonly style: Style;
  private readonly styleId: number;
  private readonly seed: number;
  private readonly roll: Dice;
  private readonly tips: Tip[] = [];
  private readonly plots: Plot[] = [];
  private readonly roads: Bundle[] = [];
  private sprouts = 0;
  /** Skyscrapers built so far. */
  private peaks = 0;
  private heart: Bundle | null = null;
  private pictureOfHeart = "";
  /** The stage its heart is at, 0 before it is finished. */
  private stands = 0;
  works: Bundle | null = null;
  private pavement: Bundle | null = null;
  private pavementLooks = "";
  private level = 0;
  /** True when a plot it wants is still empty: worth another look later. */
  wanting = false;

  constructor(
    private site: Site,
    private readonly stage: Stage,
    /** Holds the square its heart stands on. */
    private readonly ground: Bundle,
  ) {
    this.styleId = stage.land.styleAt(site.x, site.y);
    this.style = STYLES[this.styleId];
    this.spot = spotOf(stage.land, site);
    this.seed = heartSeed(site);
    this.roll = new Dice(this.seed, 1);
    this.sprout();
  }

  /** The heads of its streets, all round the square; a city that wants for
   *  plots lays more of them between the first ones, at each of its stages. */
  private sprout(): void {
    const again = this.sprouts++;
    const { streets } = this.style;
    const { core } = this.spot;
    const { roll } = this;
    const arms = roll.whole(streets.arms[0], streets.arms[1]);
    const between = (again * Math.PI) / (streets.square ? 2 : arms);
    const turn = streets.square
      ? 0
      : streets.arms[1] <= 3
        ? (roll.next() - 0.5) * 0.7
        : roll.next() * Math.PI * 2;
    const upright = streets.arms[1] === 2 && streets.square === true;
    for (let i = 0; i < arms; i++) {
      const uneven = streets.square ? 0 : (roll.next() - 0.5) * 0.5;
      const way =
        turn +
        between +
        (i / arms) * Math.PI * 2 +
        uneven * Math.min(1, streets.wander * 4) +
        (upright ? Math.PI / 2 : 0);
      const dx = Math.cos(way);
      const dy = Math.sin(way);
      // From the edge of the square.
      const out = Math.min(
        (core.w / 2 - 2) / Math.max(0.01, Math.abs(dx)),
        (core.h / 2 - 1) / Math.max(0.01, Math.abs(dy)),
      );
      this.tips.push({
        x: core.x + core.w / 2 + dx * out,
        y: core.y + core.h / 2 + dy * out,
        way,
        left: 14,
        deep: 0,
        steps: 0,
        far: roll.next() * 4,
        from: [],
        ring: false,
        side: i % 2 === 0 ? 1 : -1,
      });
    }
  }

  /** Makes the town what it should be by now. */
  tend(site: Site, rank: Rank, now: number): void {
    this.site = site;
    this.crown(rank);
    if (site.rising) return;
    const mix = mixOf(site.level, rank.mass);
    const want = housesOf(site.level, rank.mass);
    const reach = 26 + 7.5 * Math.sqrt(want);
    // Whoever founds a city or enlarges it builds at once, war or not.
    const grows = site.level > this.level;
    this.level = site.level;
    let built = 0;
    let lost = 0;
    let waits = false;
    let order = 0;
    // What stands goes before what is still to come, or to come back.
    let room = want;
    for (const plot of this.plots) {
      if (plot.built?.standing) room--;
      else if (plot.built !== null) {
        // It was torn down: by a bomb, a railway or a new neighbour.
        plot.built = null;
        plot.high = plot.tier === 4;
        plot.tier = -1;
        plot.notBefore = now + PATIENCE;
        plot.lost = true;
      }
    }
    // The highest have no room on every plot: the next one is asked, then.
    const isHigh = (p: Plot) => p.tier === 4 || (p.lost && p.high);
    const highs = () => this.plots.filter(isHigh).length;
    let passed = 0;
    const tierOf = (i: number, plot: Plot | null = null) =>
      mix.high > 0 && (highs() < mix.high || (plot !== null && isHigh(plot)))
        ? 4
        : tierAt(Math.max(0, i - passed), mix);
    const stands = (plot: Plot) => {
      if (isHigh(plot)) passed++;
    };
    this.wanting = false;
    for (const plot of this.plots) {
      if (plot.built !== null && built >= want) {
        this.stage.raze(plot.built, dice(plot.seed) * 1.5);
        plot.built = null;
        plot.tier = -1;
        continue;
      }
      const tier = tierOf(built + lost, plot);
      if (plot.built !== null) {
        built++;
        // Nobody builds on in the middle of a war, nor on a ruin.
        if (tier <= plot.tier || plot.green) {
        } else if (!grows && (plot.built.harmed || this.unsafe(plot))) {
          this.wanting = true;
        } else if (this.build(plot, tier, order * 0.12)) order++;
        stands(plot);
        continue;
      }
      if (room <= 0) continue;
      if (!grows && this.unsafe(plot)) {
        // Whoever lost it comes back, its place is kept.
        if (plot.lost) {
          lost++;
          room--;
          stands(plot);
        }
        waits = true;
      } else if (plot.notBefore > now) {
        this.wanting = true;
      } else if (this.build(plot, tier, order * 0.12)) {
        stands(plot);
        order++;
        built++;
        room--;
      } else {
        plot.notBefore = now + PATIENCE;
        // Something else stands there now: the town does without.
        if (!this.unsafe(plot)) plot.lost = false;
      }
    }
    // Nobody makes up for them further out.
    const most = waits ? 0 : 400;
    for (let guard = 0; built + lost < want && guard < most; guard++) {
      const fresh = this.pave(reach, order * 0.12);
      if (fresh === null) break;
      for (const plot of fresh) {
        this.plots.push(plot);
        if (built + lost >= want) continue;
        if (!grows && this.unsafe(plot)) {
          guard = most;
          continue;
        }
        if (this.build(plot, tierOf(built + lost), order * 0.12)) {
          stands(plot);
          order++;
          built++;
        } else {
          plot.notBefore = now + PATIENCE;
          if (plot.lost) {
            lost++;
            stands(plot);
          }
        }
      }
    }
    if (built < want) this.wanting = true;
    this.cover(reach);
  }

  private unsafe({ x, y, seed }: Plot): boolean {
    return this.stage.unsafe(x, y, dice(seed, 31));
  }

  *homes(): Generator<Bundle> {
    for (const { built, green } of this.plots) {
      if (built?.standing && !green) yield built;
    }
  }

  get core(): Bundle | null {
    return this.heart?.standing ? this.heart : null;
  }

  bundles(): Bundle[] {
    const all = [
      this.heart,
      this.pavement,
      ...this.plots.map((p) => p.built),
      ...this.roads,
    ];
    return all.filter((b): b is Bundle => b !== null && b.standing);
  }

  // ---------------------------------------------------------------- the heart

  private crown({ mass, first, pride }: Rank): void {
    const { style, seed, site } = this;
    const stage = stageOf(site.level);
    // The heart tells how great it is; the monument of a whole region goes to
    // its metropolis, or stands where many cities touch.
    const from =
      stage === 3 || (first && pride && mass >= (stage === 2 ? 4 : 6))
        ? style.great
        : stage === 2 || !first || mass >= 4
          ? style.town
          : style.village;
    const { x, y, core } = this.spot;
    // Founded on a wonder, it needs no other heart.
    const wonder = this.stage.claims.hits(core).some(isLandmark);
    const name = site.rising ? "works" : wonder ? "" : from[seed % from.length];
    // Even one that keeps its heart is seen to grow, and to grow back.
    if (!site.rising) this.stands = Math.min(this.stands, stage);
    const same = this.stands === 0 || stage <= this.stands || name === "";
    if (same && name === this.pictureOfHeart && this.heart?.standing) return;
    const had = this.heart;
    if (had !== null && had.standing) this.stage.raze(had, 0);
    if (this.works !== null) this.stage.hurry(this.works);
    this.works = null;
    const b = bundleOf(site.id, true);
    if (name !== "") {
      b.things.push(this.thing(picture(name), x, y, seed & 255, LEAST.heart));
    }
    b.patches.push({
      ...core,
      kind: Ground.Plaza,
      material: material(site.rising ? "soil" : "paving"),
      wide: 0,
      dress: Dress.Plain,
      only: 0,
      seed: seed & 0xffff,
      style: this.styleId,
      least: LEAST.heart,
      born: 0,
      gone: 0,
    });
    this.heart = b;
    this.pictureOfHeart = name;
    const { stands } = this;
    this.stands = site.rising ? 0 : stage;
    if (had === null || name === "" || stands === 0 || this.stands <= stands) {
      this.stage.raise(b, had === null ? 0 : 0.35);
    } else {
      this.works = raiseBehindWorks(this.stage, b, stage);
    }
  }

  /**
   * A large city paves the land between its houses, and out along its streets:
   * it shows from afar, and never as a round stain.
   */
  private cover(reach: number): void {
    const { site, spot } = this;
    const stage = stageOf(site.level);
    const homes = [...this.homes()].length;
    const looks =
      stage < 2 ? "" : `${stage}|${Math.floor(homes / 10)}|${site.owner}`;
    if (looks === this.pavementLooks) return;
    if (this.pavement !== null) this.stage.raze(this.pavement, 0);
    this.pavement = null;
    this.pavementLooks = looks;
    if (stage < 2) return;
    const b = bundleOf(site.id);
    const out = reach * (stage === 3 ? 1.55 : 1.3);
    const lay = (x: number, y: number, r: number, i: number) =>
      b.patches.push({
        ...this.yard({ x, y, w: 0, h: 0 }, this.seed + 977 * i, "paving"),
        ...grown({ x, y, w: 0, h: 0 }, r),
        dress: stage === 3 ? Paved.Metropolis : Paved.City,
        only: site.owner,
        least: LEAST.high,
      });
    const middle = { x: spot.x, y: spot.core.y + spot.core.h / 2 };
    lay(middle.x, middle.y, out * 0.74, 0);
    this.suburbs(middle, stage === 3 ? 6 : 3).forEach((p, i) =>
      lay(p.x, p.y, out * (0.4 + 0.16 * dice(p.seed, 41)), i + 1),
    );
    this.stage.raise(b, 0);
    this.pavement = b;
  }

  /** The houses furthest out, far from one another: where its streets end. */
  private suburbs(middle: { x: number; y: number }, most: number): Plot[] {
    const far = (p: Plot, q: { x: number; y: number }) =>
      Math.hypot(p.x - q.x, p.y - q.y);
    const homes = this.plots
      .filter((p) => p.built?.standing && !p.green)
      .sort((p, q) => far(q, middle) - far(p, middle));
    const ends: Plot[] = [];
    if (homes.length === 0) return ends;
    const apart = far(homes[0], middle) * 0.6;
    for (const p of homes) {
      if (ends.length === most || far(p, middle) < apart) break;
      if (ends.every((q) => far(p, q) > apart)) ends.push(p);
    }
    return ends;
  }

  /** The monument it has, "" when it has none. */
  pride(): string {
    const { style, pictureOfHeart: name } = this;
    return style.great.includes(name) && !style.town.includes(name) ? name : "";
  }

  // --------------------------------------------------------------- the streets

  /** One more step of the nearest street; its plots, or null when all end. */
  private pave(reach: number, delay: number): Plot[] | null {
    const { tips, roll } = this;
    const { streets } = this.style;
    let at = -1;
    for (let i = 0; i < tips.length; i++) {
      if (tips[i].far > reach) continue;
      if (at < 0 || tips[i].far < tips[at].far) at = i;
    }
    if (at < 0) {
      if (this.sprouts >= stageOf(this.level)) return null;
      this.sprout();
      return [];
    }
    const tip = tips[at];
    const { step } = streets;
    const middle = { x: this.spot.x, y: this.spot.core.y + 11 };
    let way = tip.way;
    if (tip.ring) {
      // Round and round the heart.
      const out = Math.atan2((tip.y - middle.y) * 1.25, tip.x - middle.x);
      way = out + (tip.side * Math.PI) / 2 + tip.side * 0.18;
    } else if (streets.zigzag && tip.deep === 0) {
      way += tip.side * (tip.steps % 2 === 0 ? 0.62 : -0.62);
    } else {
      way += (roll.next() - 0.5) * 2 * streets.wander;
      if (!streets.zigzag) tip.way = way;
    }
    for (const aside of streets.square ? [0] : [0, 0.5, -0.5, 1, -1]) {
      const x = tip.x + Math.cos(way + aside) * step;
      const y = tip.y + Math.sin(way + aside) * step;
      const met = this.open(tip, x, y);
      if (met === "shut") continue;
      const bearing = way + aside;
      if (aside !== 0 && !tip.ring) tip.way += aside * 0.7;
      const road = this.road(tip, x, y, delay);
      this.roads.push(road);
      const plots = met === "joins" ? [] : this.front(tip, x, y, bearing);
      if (met === "joins" || --tip.left <= 0) tips.splice(at, 1);
      const nx = -Math.sin(bearing);
      const ny = Math.cos(bearing);
      tip.steps++;
      tip.from = [road, ...tip.from].slice(0, 2);
      // A side street starts here.
      if (
        met !== "joins" &&
        tip.deep < streets.deep &&
        tip.steps % streets.every === 0 &&
        roll.next() < streets.often
      ) {
        const sides = streets.square || streets.ring ? [1, -1] : [tip.side];
        for (const s of sides) {
          const bent = streets.square ? 0 : (roll.next() - 0.5) * 0.7;
          tips.push({
            x,
            y,
            way: Math.atan2(ny * s, nx * s) + bent,
            left: streets.length,
            deep: tip.deep + 1,
            steps: 0,
            far: Math.hypot(x - middle.x, y - middle.y) + 5 * (tip.deep + 1),
            from: [road],
            ring: streets.ring !== undefined && tip.deep === 0,
            side: s === 1 ? 1 : -1,
          });
        }
        tip.side = tip.side === 1 ? -1 : 1;
      }
      tip.x = x;
      tip.y = y;
      tip.far =
        Math.hypot(x - middle.x, y - middle.y) +
        5 * tip.deep +
        dice(this.seed, tip.steps, at) * 4;
      return plots;
    }
    tips.splice(at, 1);
    return [];
  }

  /** May a street go there? It may end in another one, but not follow it. */
  private open(tip: Tip, x: number, y: number): "free" | "joins" | "shut" {
    const { land, claims } = this.stage;
    const end = { x: x - 3, y: y - 3, w: 6, h: 6 };
    const mid = { x: (tip.x + x) / 2 - 2, y: (tip.y + y) / 2 - 2, w: 4, h: 4 };
    // Streets cross railways, houses don't stand on them.
    if (!solid(land, end, this.site.owner, true)) return "shut";
    if (!solid(land, mid, 0, true)) return "shut";
    let joins = false;
    for (const c of [...claims.hits(end), ...claims.hits(mid)]) {
      if (c.bundle === this.ground && tip.steps === 0) continue;
      if (tip.from.includes(c.bundle) || c.held === Held.Wild) continue;
      if (isLandmark(c)) continue;
      if (c.held !== Held.Street) return "shut";
      joins = true;
    }
    return joins ? "joins" : "free";
  }

  private road(tip: Tip, x: number, y: number, delay: number): Bundle {
    const { streets } = this.style;
    const r: Road = tip.ring
      ? (streets.ring ?? streets.side)
      : tip.deep === 0
        ? streets.main
        : streets.side;
    const b = roadOf(
      this.site.id,
      { x: tip.x, y: tip.y },
      { x, y },
      r,
      this.styleId,
      LEAST.ground,
    );
    this.stage.raise(b, delay);
    return b;
  }

  /** The two plots along a new piece of street. */
  private front(tip: Tip, x: number, y: number, way: number): Plot[] {
    const { roll, spot } = this;
    const out: Plot[] = [];
    for (const s of [1, -1]) {
      if (roll.next() < 0.12) continue;
      const px = (tip.x + x) / 2;
      const py = (tip.y + y) / 2;
      out.push({
        x: px,
        y: py,
        nx: -Math.sin(way) * s,
        ny: Math.cos(way) * s,
        far: Math.hypot(px - spot.x, py - spot.y),
        seed: Math.floor(roll.next() * 0xffff),
        green: roll.next() < this.style.green * (tip.steps === 0 ? 0.3 : 1),
        tier: -1,
        built: null,
        notBefore: 0,
        lost: false,
        high: false,
      });
    }
    return out;
  }

  // ---------------------------------------------------------------- the plots

  /** Builds what fits on a plot, as grand as `tier` at most. */
  private build(plot: Plot, tier: number, delay: number): boolean {
    if (plot.green) return this.plant(plot, delay);
    const { style } = this;
    const lists = [
      style.houses,
      style.rows,
      style.flats,
      style.towers,
      style.skyline,
    ];
    for (let t = tier; t > Math.max(-1, plot.tier); t--) {
      const list = lists[t];
      // No two of the highest alike side by side.
      const n =
        t === 4 ? this.peaks : Math.floor(dice(plot.seed, t) * list.length);
      for (let i = 0; i < Math.min(3, list.length); i++) {
        const p = picture(list[(n + i) % list.length]);
        const b = this.house(plot, p, t);
        if (b === null) continue;
        if (this.stage.lost(b, dice(plot.seed, 31))) {
          plot.lost = true;
          plot.high = t === 4;
          return false;
        }
        if (plot.built !== null) this.stage.raze(plot.built, delay);
        this.stage.raise(b, delay + (plot.built === null ? 0 : 0.35));
        plot.built = b;
        plot.lost = false;
        plot.tier = t;
        if (t === 4) this.peaks++;
        return true;
      }
    }
    return false;
  }

  private house(plot: Plot, p: Picture, tier: number): Bundle | null {
    const { land, claims } = this.stage;
    const [w, d] = p.plot;
    const tall = d + p.rise;
    // All of it beside the street, its roof too.
    const off =
      2.5 + (Math.abs(plot.nx) * w) / 2 + (Math.abs(plot.ny) * tall) / 2;
    const x = Math.round(plot.x + plot.nx * off);
    const y = Math.round(plot.y + plot.ny * off + tall / 2);
    const ground = { x: x - w / 2, y: y - d, w, h: d };
    if (!solid(land, grown(ground, BORDER), this.site.owner)) return null;
    const low = Math.min(p.rise, 7);
    const claim = {
      x: x - w / 2 - 1,
      y: y - d - low,
      w: w + 2,
      h: d + low + 1,
    };
    if (!claims.free(claim, plot.built)) return null;
    // Nothing tall may stand before what matters.
    const all = { x: x - w / 2, y: y - tall, w, h: tall };
    if (claims.hits(all).some((c) => c.held === Held.Core)) return null;

    const b = bundleOf(this.site.id);
    const least = [LEAST.house, LEAST.row, LEAST.flat, LEAST.tower, LEAST.high][
      tier
    ];
    b.things.push(this.thing(p, x, y, plot.seed & 255, least));
    b.claims.push({ ...claim, held: Held.House, bundle: b });
    b.patches.push(
      this.yard(ground, plot.seed, tier === 0 ? this.style.yard : "paving"),
    );
    // A tree by the house, on whichever side there is room.
    if (tier < 2 && dice(plot.seed, 11) < 0.5) {
      const t = this.treeOf(plot.seed);
      const s = dice(plot.seed, 12) < 0.5 ? 1 : -1;
      for (const side of [s, -s]) {
        const tx = Math.round(x + side * (w / 2 + t.plot[0] / 2 + 1));
        if (this.tree(b, t, tx, y - (plot.seed % 3), plot.seed)) break;
      }
    }
    return b;
  }

  /** A plot left to trees. */
  private plant(plot: Plot, delay: number): boolean {
    const b = bundleOf(this.site.id);
    const cx = plot.x + plot.nx * 9;
    const cy = plot.y + plot.ny * 9 + 3;
    const n = 2 + (plot.seed % 3);
    for (let i = 0; i < n; i++) {
      const a = dice(plot.seed, i, 21) * Math.PI * 2;
      const r = i === 0 ? 0 : 4 + dice(plot.seed, i, 22) * 3;
      const x = Math.round(cx + Math.cos(a) * r);
      const y = Math.round(cy + Math.sin(a) * r * 0.8);
      this.tree(b, this.treeOf(plot.seed + i * 7), x, y, plot.seed + i);
    }
    if (b.things.length === 0) return false;
    const { land } = this.stage;
    const ground = { x: cx - 6, y: cy - 8, w: 12, h: 10 };
    if (solid(land, ground))
      b.patches.push(this.yard(ground, plot.seed, "grass"));
    b.things.sort((p, q) => p.y - q.y);
    this.stage.raise(b, delay);
    plot.built = b;
    plot.lost = false;
    plot.tier = 0;
    return true;
  }

  private treeOf(seed: number): Picture {
    const { trees } = this.style;
    return picture(trees[Math.floor(dice(seed, 13) * trees.length)]);
  }

  private tree(b: Bundle, t: Picture, x: number, y: number, seed: number) {
    const r: Rect = { x: x - 2, y: y - 4, w: 4, h: 4 };
    const { land, claims } = this.stage;
    if (!solid(land, grown(r, 1), this.site.owner)) return false;
    if (!claims.free(r)) return false;
    if (b.claims.some((c) => overlap(c, r))) return false;
    b.things.push(this.thing(t, x, y, seed & 255, LEAST.tree));
    b.claims.push({ ...r, held: Held.Tree, bundle: b });
    return true;
  }

  private yard(r: Rect, seed: number, of: string): Patch {
    return {
      ...grown(r, 5),
      kind: Ground.Yard,
      material: material(of),
      wide: 0,
      dress: Dress.Plain,
      only: 0,
      seed: seed & 0xffff,
      style: this.styleId,
      least: LEAST.ground,
      born: 0,
      gone: 0,
    };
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
      x,
      y,
      seed,
      style: this.styleId,
      least,
      afloat: 0,
      state: State.Well,
      born: 0,
      gone: 0,
    };
  }
}

/** How many of its plots are how grand. */
interface Mix {
  /** Skyscrapers, only in a metropolis. */
  high: number;
  towers: number;
  flats: number;
  rows: number;
}

/**
 * What a city of this level builds, with neighbours that make it `mass`. Each
 * of its stages is a leap: a town of houses, a city of blocks, a metropolis
 * under its skyline.
 */
export function mixOf(level: number, mass: number): Mix {
  const whole = {
    high: 0,
    towers: mass >= 6 ? Math.min(10, Math.floor((mass - 3) / 2.5)) : 0,
    flats: mass >= 3 ? Math.min(18, Math.floor(mass * 0.9)) : 0,
    rows: mass >= 2 ? Math.min(24, Math.floor(mass * 1.4)) : 0,
  };
  const from = level - 3;
  const great = level - 6;
  const own = [
    whole,
    { high: 0, towers: 1 + from, flats: 7 + from, rows: 8 + from },
    {
      high: Math.min(10, 4 + great),
      towers: Math.min(12, 6 + great),
      flats: Math.min(20, 12 + great),
      rows: 14,
    },
  ][stageOf(level) - 1];
  return {
    high: own.high,
    towers: Math.max(whole.towers, own.towers),
    flats: Math.max(whole.flats, own.flats),
    rows: Math.max(whole.rows, own.rows),
  };
}

/** How many plots it builds on. */
export function housesOf(level: number, mass: number): number {
  const own = [3 + 4 * level, 10 + 4 * level, 22 + 4 * level];
  return Math.min(
    80,
    Math.round(own[stageOf(level) - 1] + 0.8 * (mass - level)),
  );
}

/** What the `i`th plot from the square is, the highest left out: 0 a house, 1 a
 *  row, 2 flats, 3 a tower. */
function tierAt(i: number, { towers, flats, rows }: Mix): number {
  if (i < towers) return 3;
  if (i < towers + flats) return 2;
  if (i < towers + flats + rows) return 1;
  return 0;
}

/** What picks the heart of a town, and rolls its streets. */
export function heartSeed(site: Site): number {
  return Math.floor(dice(site.x, site.y, 9) * 0xffffff);
}

/** A piece of street from one place to another. */
export function roadOf(
  site: number,
  a: { x: number; y: number },
  b: { x: number; y: number },
  [name, wide, dress]: Road,
  style: number,
  least: number,
): Bundle {
  const out = bundleOf(site);
  const pad = 4;
  const rect = {
    x: Math.min(a.x, b.x) - pad,
    y: Math.min(a.y, b.y) - pad,
    w: Math.abs(a.x - b.x) + 2 * pad,
    h: Math.abs(a.y - b.y) + 2 * pad,
  };
  out.patches.push({
    ...rect,
    kind: a.x < b.x === a.y < b.y ? Ground.Down : Ground.Up,
    material: material(name),
    wide,
    dress,
    only: 0,
    seed: Math.floor(dice(Math.round(a.x), Math.round(b.y)) * 0xffff),
    style,
    least,
    born: 0,
    gone: 0,
  });
  // In short pieces: the box of a slanting one would hold too much.
  const n = Math.max(1, Math.round(Math.hypot(a.x - b.x, a.y - b.y) / 3));
  for (let i = 0; i < n; i++) {
    const claim: Claim = {
      x: a.x + ((b.x - a.x) * (i + 0.5)) / n - 1.5,
      y: a.y + ((b.y - a.y) * (i + 0.5)) / n - 1.5,
      w: 3,
      h: 3,
      held: Held.Street,
      bundle: out,
    };
    out.claims.push(claim);
  }
  return out;
}
