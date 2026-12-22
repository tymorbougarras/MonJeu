/**
 * Towns: how dense each block of streets is, and what stands on it. Every
 * city is a hill of density; where the hills of a country's cities meet they
 * add up, so that several cities close together make one great one, with its
 * towers in the middle and its suburbs all round.
 */

import type { Block } from "./Blocks";
import { blocksIn } from "./Blocks";
import { Dice, dice } from "./Dice";
import { PX, type Picture, picture } from "./PlaceAtlas";
import { Ground, type Rect, type Site, type Survey } from "./PlacePlan";
import { LOOKS, type Look } from "./Regions";

/** Quarter tiles from a city to its last houses, at most. */
export const FURTHEST = 21 * PX;
/** Cities closer than this make each other greater, tiles. */
const NEIGHBOURS = 26;

/** One city's hill. */
export interface Hill {
  site: Site;
  x: number;
  y: number;
  /** Quarter tiles. */
  reach: number;
  height: number;
  /** Its own size and its neighbours'. */
  mass: number;
  /** The greatest of the cities that touch: the capital of the place. */
  first: boolean;
}

/** The hills of all the cities of one country. */
export function hills(cities: readonly Site[]): Hill[] {
  return cities.map((site) => {
    let mass = Math.max(1, site.level);
    let first = true;
    for (const other of cities) {
      if (other === site || other.owner !== site.owner) continue;
      const d = Math.hypot(other.x - site.x, other.y - site.y);
      if (d < NEIGHBOURS) {
        mass += Math.max(1, other.level) * 0.7 * (1 - d / NEIGHBOURS);
        first &&=
          site.level > other.level ||
          (site.level === other.level && site.id < other.id);
      }
    }
    return {
      site,
      x: site.x * PX + 2,
      y: site.y * PX + 2,
      reach: Math.min(FURTHEST, (6.4 + 3.4 * Math.sqrt(mass)) * PX),
      height: Math.min(1.5, 0.55 + 0.14 * mass),
      mass,
      first,
    };
  });
}

/** How dense the town is at a place, 0 out in the country. */
export function density(
  of: readonly Hill[],
  owner: number,
  x: number,
  y: number,
): number {
  let sum = 0;
  for (const h of of) {
    if (h.site.owner !== owner) continue;
    // Seen from above, a town is as wide as it is deep.
    const d = Math.hypot(x - h.x, y - h.y) / h.reach;
    if (d < 1) sum += h.height * (1 - d * d) ** 2 + 0.2 * (1 - d);
  }
  return sum;
}

/** Below this, open country. */
const COUNTRY = 0.09;
const HOUSES_TO = 0.4;
const TOWN_TO = 0.68;
const CITY_TO = 0.95;

/** Half a street. */
const KERB = 2;

/** Lays out one block. */
export function buildBlock(
  survey: Survey,
  block: Block,
  of: readonly Hill[],
): void {
  const cx = block.x + block.w / 2;
  const cy = block.y + block.h / 2;
  const { land } = survey;
  const tx = Math.floor(cx / PX);
  const ty = Math.floor(cy / PX);
  const holder = land.ownerAt(tx, ty);
  if (holder === 0 || !land.isLand(tx, ty)) return;
  const rough = (dice(block.seed, 5) - 0.5) * 0.16;
  const [owner, dense] = townOf(survey, block, of, holder, cx, cy);
  const thick = dense + rough;
  if (thick < COUNTRY) return;

  const look = LOOKS[land.regionAt(tx, ty)];
  const roll = new Dice(block.seed, 17);
  const near = nearest(of, owner, cx, cy);
  const turn = near / PX;
  const yard: Rect = {
    x: block.x + KERB,
    y: block.y + KERB,
    w: block.w - 2 * KERB,
    h: block.h - 2 * KERB,
  };
  const park = thick > HOUSES_TO && roll.next() < 0.1;
  const kind = park
    ? Ground.Park
    : thick < HOUSES_TO
      ? Ground.Suburb
      : thick < TOWN_TO
        ? Ground.Town
        : Ground.City;
  const { x, y, w, h } = block;
  survey.lay(kind, { x, y, w, h }, owner, block.seed & 0xffff, turn);

  const put = (p: Picture, x: number, y: number, late = 0): boolean =>
    survey.put(p, x, y, owner, roll.whole(0, 255), turn + late);
  if (park) {
    planted(yard, roll, look, put, 0.5);
    put(picture("fountain"), Math.round(cx), Math.round(cy) + 4);
    return;
  }

  // Rows of buildings, each facing the south.
  const rows = thick < TOWN_TO ? Math.max(1, Math.floor(yard.h / 11)) : 1;
  const deep = Math.floor(yard.h / rows);
  for (let r = 0; r < rows; r++) {
    const foot = yard.y + deep * (r + 1) - (r === rows - 1 ? 0 : 1);
    let x = yard.x + (thick < HOUSES_TO ? roll.whole(0, 3) : 0);
    const end = yard.x + yard.w;
    let tries = 0;
    while (x < end - 5 && tries++ < 12) {
      const p = choose(look, thick, roll, end - x, deep, (plot) =>
        survey.headroom({ x, y: foot - plot[1], w: plot[0], h: plot[1] }),
      );
      if (p === null) break;
      const w = p.plot[0];
      const empty = thick < HOUSES_TO && roll.next() < 0.22;
      if (!empty) put(p, x + w / 2, foot, r * 0.4);
      // Trees between the houses, less and less of them.
      const gap =
        thick < HOUSES_TO ? roll.whole(2, 5) : thick < TOWN_TO ? 1 : 2;
      if (gap >= 4 || empty) {
        const t = picture(roll.pick(look.trees));
        put(t, x + (empty ? w / 2 : w + 2), foot - roll.whole(0, 3), 1);
      }
      x += w + gap;
    }
  }
  // Trees along what is left of the pavements.
  if (thick > HOUSES_TO) planted(yard, roll, look, put, 0.4);
}

/**
 * Whose town a block is part of, and how dense that town is there. The town of
 * the country that holds the land; but streets once laid stay a part of the
 * town that laid them, whoever holds them now.
 */
function townOf(
  survey: Survey,
  block: Block,
  of: readonly Hill[],
  holder: number,
  x: number,
  y: number,
): [number, number] {
  const laid = survey.before.townAt(block.x, block.y);
  const mine = density(of, holder, x, y);
  if (laid === 0 || laid === holder) return [holder, mine];
  let best: [number, number] = [laid, density(of, laid, x, y)];
  if (best[1] > COUNTRY) return best;
  best = [holder, mine];
  // The town itself has just fallen, and this part of it hasn't yet.
  for (const { site } of of) {
    const d = density(of, site.owner, x, y);
    if (d > best[1]) best = [site.owner, d];
  }
  return best;
}

/** Trees over a yard, spread but not in rows. */
function planted(
  yard: Rect,
  roll: Dice,
  look: Look,
  put: (p: Picture, x: number, y: number, late?: number) => boolean,
  share: number,
): void {
  for (let y = yard.y + 6; y <= yard.y + yard.h; y += 5) {
    for (let x = yard.x + 3; x < yard.x + yard.w - 2; x += 6) {
      if (roll.next() > share) continue;
      put(
        picture(roll.pick(look.trees)),
        x + roll.whole(-1, 2),
        y + roll.whole(-2, 0),
        1,
      );
    }
  }
}

function nearest(
  of: readonly Hill[],
  owner: number,
  x: number,
  y: number,
): number {
  let least = FURTHEST;
  for (const h of of) {
    if (h.site.owner === owner) {
      least = Math.min(least, Math.hypot(x - h.x, y - h.y));
    }
  }
  return least;
}

/** Something for a plot this wide and deep, that hides nothing behind it. */
function choose(
  look: Look,
  thick: number,
  roll: Dice,
  wide: number,
  deep: number,
  room: (plot: readonly number[]) => number,
): Picture | null {
  const lists =
    thick < HOUSES_TO
      ? [look.houses]
      : thick < TOWN_TO
        ? [look.rows, look.rows, look.houses]
        : thick < CITY_TO
          ? [look.flats, look.flats, look.rows]
          : [look.towers, look.towers, look.flats];
  const fits = (p: Picture) =>
    p.plot[0] <= wide && p.plot[1] <= deep + 3 && p.rise <= room(p.plot) + 6;
  for (let i = 0; i < 4; i++) {
    const p = picture(roll.pick(roll.pick(lists)));
    if (fits(p)) return p;
  }
  // Whatever still goes in.
  for (const list of [look.rows, look.houses]) {
    for (const name of list) {
      const p = picture(name);
      if (fits(p)) return p;
    }
  }
  return null;
}

/** The core of a city: a square, and what a town is proud of on it. */
export function buildHeart(survey: Survey, hill: Hill): void {
  const { site } = hill;
  const { x, y, core } = survey.spot(site);
  const look = LOOKS[survey.land.regionAt(site.x, site.y)];
  const seed = Math.floor(dice(site.x, site.y, 9) * 0xffff);
  survey.lay(Ground.Square, core, site.owner, seed, 0);
  const main = picture(
    !hill.first
      ? look.seconds[seed % look.seconds.length]
      : hill.mass >= 4
        ? look.great
        : look.heart,
  );
  survey.stand(main, x, y, seed & 255, 0);
}

/** Every town of an area (quarter tiles): blocks whose corner is in it. */
export function buildTowns(
  survey: Survey,
  area: Rect,
  of: readonly Hill[],
): void {
  if (of.length === 0) return;
  const inside = (x: number, y: number) =>
    x >= area.x && y >= area.y && x < area.x + area.w && y < area.y + area.h;
  for (const b of blocksIn(area.x, area.y, area.x + area.w, area.y + area.h)) {
    if (inside(b.x, b.y)) buildBlock(survey, b, of);
  }
  for (const h of of) {
    if (inside(h.x, h.y)) buildHeart(survey, h);
  }
}
