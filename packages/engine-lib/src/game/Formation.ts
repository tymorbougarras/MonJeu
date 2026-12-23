import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { cosTurn } from "../DetMath";

// SovNation: the five ways a fleet stands on the sea. One place per ship, all
// from the same few numbers, so that what a player sees before giving the
// order (the client draws it) is what the ships then do (the engine).
//
// A place is first a spot in the fleet's own frame: so many tiles ahead of
// its anchor, so many to its right. The anchor is what the fleet is about:
// the point clicked, the ship it escorts, the port it closes.

export const FORMATIONS = [
  "line",
  "escort",
  "blockade",
  "patrol",
  "scatter",
] as const;
export type Formation = (typeof FORMATIONS)[number];

/** A ship's place in the frame of its fleet, and which way its bow points:
 *  (bowAhead, bowSide) is of length 1. */
export interface Spot {
  ahead: number;
  side: number;
  bowAhead: number;
  bowSide: number;
}

/** A ship's place on the map, and the way its bow points. */
export interface Place {
  x: number;
  y: number;
  dx: number;
  dy: number;
}

// A warship is drawn 14 tiles long and 4 wide, a carrier 25 and 9
// (UnitLooks.ts): these keep open water between any two of them.
/** Tiles between two ships side by side. */
const ABREAST = 9;
/** Tiles from one ship's middle to the next one's, bow to stern. */
const ASTERN = 18;
/** The same for the carriers. */
const CARRIER_ABREAST = 16;

/** Ships in one row of a line, before a second one forms behind it. */
const LINE_ROW = 9;
const LINE_ROWS_APART = 19;
/** Carriers stay behind the guns, submarines go before them. */
const LINE_CARRIERS = 30;
const LINE_SUBS = 20;

/** The rings of an escort: how far out, and how many ships each holds. */
const ESCORT_RINGS = [
  { r: 24, ships: 6 },
  { r: 40, ships: 10 },
  { r: 56, ships: 16 },
] as const;

/** A blockade's barrier: how far off the port, and the turn it spans. */
export const BLOCKADE_RADIUS = 34;
/** Ships in the first row, before a second one closes its gaps from behind. */
const BLOCKADE_FRONT = 8;
const BLOCKADE_ROW = 14;
const BLOCKADE_SPAN = 0.42;

const PATROL_LEAST = 20;
const PATROL_MOST = 52;

/** A dispersed fleet keeps this much between ships: past the heart of an
 *  atom bomb's blast (Balance.ATOM_BLAST), so that one bomb sinks one. */
const SCATTER = 25;

const TAU = 6.283185307179586;
const sinTurn = (turns: number): number => cosTurn(turns - 0.25);

const ahead = (a: number, s: number): Spot => ({
  ahead: a,
  side: s,
  bowAhead: 1,
  bowSide: 0,
});

/** 0, 1, -1, 2, -2…: the middle first, then either side of it. */
function fromMiddle(k: number): number {
  return k % 2 === 1 ? (k + 1) / 2 : -k / 2;
}

/** `n` ships in rows of at most `row`, the first row at `first` tiles ahead,
 *  the others behind it, each ship in the gap of the row before. */
function rows(
  n: number,
  row: number,
  gap: number,
  first: number,
  step: number,
): Spot[] {
  const out: Spot[] = [];
  for (let i = 0; i < n; i++) {
    const rank = Math.floor(i / row);
    const inRow = Math.min(row, n - rank * row);
    // An even row stands astride the middle.
    const shift = (inRow % 2 === 0 ? -0.5 : 0) + (rank % 2 === 1 ? 0.5 : 0);
    out.push(
      ahead(first + rank * step, (fromMiddle(i - rank * row) + shift) * gap),
    );
  }
  return out;
}

/** Ships on a circle, sailing round it (clockwise on the screen). */
function circle(n: number, r: number): Spot[] {
  const out: Spot[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const a = cosTurn(t);
    const s = sinTurn(t);
    out.push({ ahead: a * r, side: s * r, bowAhead: -s, bowSide: a });
  }
  return out;
}

/** How wide the circle of a patrol of `n` ships is. */
export function patrolRadius(n: number): number {
  return Math.min(PATROL_MOST, Math.max(PATROL_LEAST, 12 + n * 3));
}

/** The warships sail round, what is slow stays inside. */
function patrol(types: readonly UnitType[]): Spot[] {
  const guns = types.filter((t) => t === UnitType.Warship).length;
  const slow = types.length - guns;
  if (guns === 0) return line(types);
  const ring = guns === 1 ? [ahead(0, 0)] : circle(guns, patrolRadius(guns));
  const inside = slow === 1 ? [ahead(0, 0)] : innerSpots(slow);
  let g = 0;
  let i = 0;
  return types.map((t) => (t === UnitType.Warship ? ring[g++] : inside[i++]));
}

/** Around the middle of a patrol, side by side. */
function innerSpots(n: number): Spot[] {
  return rows(n, 3, CARRIER_ABREAST, 0, -LINE_CARRIERS);
}

function line(types: readonly UnitType[]): Spot[] {
  const guns: number[] = [];
  const carriers: number[] = [];
  const subs: number[] = [];
  types.forEach((t, i) =>
    (t === UnitType.AircraftCarrier
      ? carriers
      : t === UnitType.Submarine
        ? subs
        : guns
    ).push(i),
  );
  const out: Spot[] = new Array(types.length);
  const put = (who: number[], spots: Spot[]): void =>
    who.forEach((i, k) => (out[i] = spots[k]));
  const front = guns.length > 0 ? LINE_SUBS : 0;
  put(guns, rows(guns.length, LINE_ROW, ABREAST, 0, -LINE_ROWS_APART));
  put(
    subs,
    rows(subs.length, LINE_ROW, ABREAST * 2, front, LINE_ROWS_APART - 4),
  );
  const last = Math.max(0, Math.ceil(guns.length / LINE_ROW) - 1);
  const behind =
    guns.length + subs.length > 0
      ? -(LINE_CARRIERS + last * LINE_ROWS_APART)
      : 0;
  put(
    carriers,
    rows(carriers.length, 5, CARRIER_ABREAST, behind, -LINE_CARRIERS),
  );
  return out;
}

function escort(n: number): Spot[] {
  const out: Spot[] = [];
  for (const ring of ESCORT_RINGS) {
    const here = Math.min(ring.ships, n - out.length);
    // The first ship leads; the ring is a little longer than it is wide, as
    // the ship it surrounds is. They all sail its way.
    for (let i = 0; i < here; i++) {
      const t = i / here;
      out.push(ahead(cosTurn(t) * ring.r * 1.1, sinTurn(t) * ring.r * 0.85));
    }
    if (out.length === n) return out;
  }
  // Past three full rings, the rest shares the last one's places, further.
  while (out.length < n) {
    const s = out[out.length - ESCORT_RINGS[2].ships];
    out.push(ahead(s.ahead * 1.3, s.side * 1.3));
  }
  return out;
}

/** How far off its port the first row of a blockade of `n` ships stands: far
 *  enough for up to BLOCKADE_FRONT ships to hold hands, bow to stern. */
function blockadeRadius(n: number): number {
  const front = Math.min(n, BLOCKADE_FRONT) - 1;
  return Math.max(BLOCKADE_RADIUS, (front * ASTERN) / (TAU * BLOCKADE_SPAN));
}

function blockade(n: number): Spot[] {
  const out: Spot[] = [];
  const first = blockadeRadius(n);
  for (let rank = 0; out.length < n; rank++) {
    const r = first + rank * BLOCKADE_ROW;
    const here = Math.min(BLOCKADE_FRONT + rank, n - out.length);
    // Few ships leave gaps, not an open flank, up to half as much again.
    const step = Math.min(
      BLOCKADE_SPAN / Math.max(1, here - 1),
      (ASTERN * 1.5) / (TAU * r),
    );
    for (let i = 0; i < here; i++) {
      const t = (i - (here - 1) / 2) * step;
      const a = cosTurn(t);
      const s = sinTurn(t);
      out.push({ ahead: a * r, side: s * r, bowAhead: -s, bowSide: a });
    }
  }
  return out;
}

/** The seeds of a sunflower: as far from each other in every direction. */
function scatter(n: number): Spot[] {
  const out: Spot[] = [];
  for (let i = 0; i < n; i++) {
    const r = n === 1 ? 0 : SCATTER * 0.6 * Math.sqrt(i + 0.5);
    const t = i * 0.381966;
    out.push(ahead(cosTurn(t) * r, sinTurn(t) * r));
  }
  return out;
}

/**
 * The spots of a fleet of `types`, one per ship in the same order.
 */
export function formationSpots(
  formation: Formation,
  types: readonly UnitType[],
): Spot[] {
  const n = types.length;
  switch (formation) {
    case "line":
      return line(types);
    case "escort":
      return escort(n);
    case "blockade":
      return blockade(n);
    case "patrol":
      return patrol(types);
    case "scatter":
      return scatter(n);
  }
}

/** Ships of a wedge, each this far behind and beside the one before it. */
const WEDGE_BEHIND = 9;
const WEDGE_BESIDE = 9;
const WEDGE = 9;
/** Ships in single file. */
export const FILE_GAP = 18;

/**
 * How the fleet goes from one place to another: a line and an escort keep
 * their shape, a dispersed fleet stays apart, the others sail in a wedge.
 */
export function travelSpots(
  formation: Formation,
  types: readonly UnitType[],
): Spot[] {
  if (formation !== "patrol" && formation !== "blockade") {
    return formationSpots(formation, types);
  }
  let guns = 0;
  let subs = 0;
  let carriers = 0;
  const heavy = types.filter((t) => t === UnitType.AircraftCarrier).length;
  return types.map((t) => {
    if (t === UnitType.AircraftCarrier) {
      // In the hollow of the wedge, one behind the other.
      return ahead(-24 - 30 * carriers++, 0);
    }
    if (t === UnitType.Submarine) {
      const k = subs++;
      return ahead(16 + 15 * (k >> 1), k % 2 === 0 ? -8 : 8);
    }
    const k = guns++;
    const rank = (k % WEDGE) + (heavy > 0 ? 1 : 0);
    const wing = (rank + 1) >> 1;
    const back = Math.floor(k / WEDGE) * 34;
    return ahead(
      -wing * WEDGE_BEHIND - back,
      (rank % 2 === 0 ? 1 : -1) * wing * WEDGE_BESIDE,
    );
  });
}

/** The spots of `n` ships in single file, the first at the head. */
export function fileSpots(n: number): Spot[] {
  const out: Spot[] = [];
  for (let i = 0; i < n; i++) out.push(ahead(-i * FILE_GAP, 0));
  return out;
}

/** Where a spot is on the map, for a fleet at (x, y) that faces (fx, fy), a
 *  vector of length 1. The map's y goes down, so its right is (-fy, fx). */
export function placeOf(
  spot: Spot,
  x: number,
  y: number,
  fx: number,
  fy: number,
): Place {
  return {
    x: x + spot.ahead * fx - spot.side * fy,
    y: y + spot.ahead * fy + spot.side * fx,
    dx: spot.bowAhead * fx - spot.bowSide * fy,
    dy: spot.bowAhead * fy + spot.bowSide * fx,
  };
}

/**
 * How much room there is on the sea at (x, y): the depth of the map there
 * (GameMap.magnitude: half the tiles to the nearest shore), or -1 where no
 * ship can be. Both sides of the game ask it of their own map.
 */
export type SeaRoom = (x: number, y: number) => number;

/** The way out to sea from a point of a coast: the mean of the ways there is
 *  open water. Null in the middle of the sea (or of the land). */
export function seaward(
  x: number,
  y: number,
  room: SeaRoom,
): readonly [number, number] | null {
  let sx = 0;
  let sy = 0;
  for (let k = 0; k < 32; k++) {
    const cx = cosTurn(k / 32);
    const cy = sinTurn(k / 32);
    for (let r = 6; r <= 48; r += 6) {
      if (room(Math.round(x + cx * r), Math.round(y + cy * r)) >= 0) {
        sx += cx;
        sy += cy;
      }
    }
  }
  const l = Math.sqrt(sx * sx + sy * sy);
  return l < 6 ? null : [sx / l, sy / l];
}

/** How far a place without room may be moved along its own ray... */
const SETTLE_RAY = 18;
/** ...and any way round it. */
const SETTLE_AROUND = 32;
/** Room a ship at anchor wants (half the tiles to the shore: it is drawn 14
 *  long), and what it makes do with in a strait. */
const ANCHOR_ROOM = [4, 2, 0] as const;

/**
 * The places of a fleet, each with water around it: one that falls on land, on
 * ice, too near a shore or another ship's is moved toward the anchor or away
 * from it, then to the nearest place around that has room. One that finds
 * none is null.
 *
 * @param others - places that other ships have already.
 * @param least - the room it makes do with from the start (ANCHOR_ROOM).
 */
export function formationPlaces(
  formation: Formation,
  types: readonly UnitType[],
  at: { x: number; y: number; fx: number; fy: number },
  room: SeaRoom,
  others: readonly Place[] = [],
  least?: number,
): Array<Place | null> {
  const taken: Place[] = [...others];
  const rooms = least === undefined ? ANCHOR_ROOM : [least];
  return formationSpots(formation, types).map((spot) => {
    const place = placeOf(spot, at.x, at.y, at.fx, at.fy);
    // The very spot of the order, wherever a ship can float.
    const middle = spot.ahead === 0 && spot.side === 0;
    for (const least of middle ? [0] : rooms) {
      const found = settle(place, at, taken, room, least);
      if (found === null) continue;
      taken.push(found);
      return found;
    }
    return null;
  });
}

/** Water kept clear around a ship: longer than wide, as it is. */
export const CLEAR_AHEAD = 16;
export const CLEAR_SIDE = 7;

/** Whether (x, y) is in the water a ship at `p` keeps clear. */
export function tooClose(p: Place, x: number, y: number): boolean {
  const ex = x - p.x;
  const ey = y - p.y;
  const along = (ex * p.dx + ey * p.dy) / CLEAR_AHEAD;
  const across = (ey * p.dx - ex * p.dy) / CLEAR_SIDE;
  return along * along + across * across < 1;
}

function settle(
  place: Place,
  at: { x: number; y: number },
  taken: readonly Place[],
  room: SeaRoom,
  least: number,
): Place | null {
  const free = (x: number, y: number): boolean => {
    if (room(Math.round(x), Math.round(y)) < least) return false;
    for (const p of taken) if (tooClose(p, x, y)) return false;
    return true;
  };
  if (free(place.x, place.y)) return place;
  // In and out along its own ray first: a barrier keeps its shape.
  const rx = place.x - at.x;
  const ry = place.y - at.y;
  const r = Math.sqrt(rx * rx + ry * ry);
  if (r > 1) {
    for (let d = 3; d <= SETTLE_RAY; d += 3) {
      for (const k of [(r - d) / r, (r + d) / r]) {
        if (k <= 0) continue;
        const x = at.x + rx * k;
        const y = at.y + ry * k;
        if (free(x, y)) return { ...place, x, y };
      }
    }
  }
  for (let d = 4; d <= SETTLE_AROUND; d += 4) {
    for (let k = 0; k < 16; k++) {
      const x = place.x + cosTurn(k / 16) * d;
      const y = place.y + sinTurn(k / 16) * d;
      if (free(x, y)) return { ...place, x, y };
    }
  }
  return null;
}

const UNCROSS_PASSES = 12;

/**
 * Which place each ship takes: of all the pairs, the nearest first, and only
 * a carrier or a submarine to its own kind of place. Ships that are already
 * well placed keep their place, and routes cross as little as they can.
 */
export function assignPlaces(
  ships: ReadonlyArray<{ x: number; y: number; type: UnitType }>,
  places: ReadonlyArray<{ x: number; y: number } | null>,
  types: readonly UnitType[],
): number[] {
  const pairs: Array<readonly [number, number, number]> = [];
  ships.forEach((s, i) => {
    places.forEach((p, j) => {
      if (p === null || types[j] !== s.type) return;
      const dx = p.x - s.x;
      const dy = p.y - s.y;
      pairs.push([dx * dx + dy * dy, i, j]);
    });
  });
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const out = new Array<number>(ships.length).fill(-1);
  const used = new Array<boolean>(places.length).fill(false);
  for (const [, i, j] of pairs) {
    if (out[i] !== -1 || used[j]) continue;
    out[i] = j;
    used[j] = true;
  }
  uncross(ships, places, out);
  return out;
}

/** Two ships of a kind whose ways would be shorter the other way round change
 *  places, until there are none: nobody sails through the ranks. */
function uncross(
  ships: ReadonlyArray<{ x: number; y: number; type: UnitType }>,
  places: ReadonlyArray<{ x: number; y: number } | null>,
  taken: number[],
): void {
  for (let pass = 0; pass < UNCROSS_PASSES; pass++) {
    let changed = false;
    for (let i = 0; i < ships.length; i++) {
      for (let j = i + 1; j < ships.length; j++) {
        const [a, b] = [ships[i], ships[j]];
        const p = places[taken[i]];
        const q = places[taken[j]];
        if (a.type !== b.type || !p || !q) continue;
        // The sum of the squares of both ways, less that of the others.
        const gain = (a.x - b.x) * (q.x - p.x) + (a.y - b.y) * (q.y - p.y);
        if (gain <= 0.01) continue;
        [taken[i], taken[j]] = [taken[j], taken[i]];
        changed = true;
      }
    }
    if (!changed) return;
  }
}
