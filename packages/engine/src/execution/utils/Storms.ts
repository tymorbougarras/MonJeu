import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  type ActiveWorldEvent,
  WEATHER_HULL_FLOOR,
  WORLD_EVENTS,
  type WorldEventInfo,
  WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";
import { underCoastalGuns } from "../../game/CoastalToll";
import { missionOf } from "../../game/Fleet";
import type { Game, Player, Unit } from "../../game/Game";
import { worldEvents } from "../../game/WorldEventState";
import type { WaterPathFinder } from "../../pathfinding/PathFinder";
import { waterClearOf } from "./Seamanship";

/**
 * SovNation: captains and the storms. A storm at sea or a hurricane crosses
 * its waters in a straight line that every sailor is told of as it is
 * announced. A ship whose way will meet it, there and then, weighs once:
 * - the way round, on either side of where the storm WILL be, in one wide
 *   curve taken early;
 * - lying still short of it until the worst has passed, or not sailing yet: a
 *   merchant in its port and a boat on its beach are sheltered;
 * - going through.
 * All three are counted in time: what the sea would take (a merchant sunk
 * with its cargo, soldiers drowned, a hull to mend) is worth so many ticks,
 * more for a ship in a bad state, less for one that an army waits for. The
 * cheapest wins; with no other way, that is through.
 *
 * It holds that course until its orders or its way change, or until another
 * storm is announced: storms never turn. A ship that keeps station somewhere
 * leaves the path of the storm for the closest water it spares, then comes
 * back. Sent there while the storm was known, it goes and stays: its owner is
 * warned instead.
 */

const STORMS: ReadonlySet<WorldEventKind> = new Set([
  WorldEventKind.SeaStorm,
  WorldEventKind.Hurricane,
]);

/** How far apart it looks at the water of a route (tiles). */
const LOOK_TILES = 4;
/** A storm is taken to be this much wider than it is, on any route... */
const EDGE = 3;
/** ...and the ways round it leave it that much room (tiles). */
const SEA_ROOM = 12;
/** The curve leaves the old route, and comes back to it, so many times the
 *  storm's radius away from it: the widest it finds water for. */
const REACHES = [3, 1.6, 0.8] as const;
/** How far out it swings: so many times what clears the storm. */
const SWINGS = [1, 1.25, 1.6] as const;
/** It leaves a route only to save that many ticks, or lies still to save
 *  that many. */
const WORTH_TURNING = 5;
const WORTH_WAITING = 20;
/** It looks for the moment to go on every so many ticks. */
const WAIT_STEP = 20;

/** No captain sails into one lightly, whatever it takes from the ship: he goes
 *  that much out of his way first (ticks). */
const RESPECT = 120;
/** What a merchant that sinks costs its owner besides its voyage (ticks), and
 *  how many times over its captain counts that: nobody likes to sink. */
const MERCHANT_LOST = 300;
const CAUTION = 3;
/** One soldier in a hundred that drowns, for a boat that holds few of them;
 *  twice that for one that holds a tenth of the country's (ticks). */
const DROWNED = 15;
const FULL_BOAT = 0.1;
/** A whole hull, as long as it takes to mend half of it at sea (ticks): a
 *  ship mends as it goes. */
const HULL = 1500;
/** Below that share of its hull a ship is hurt: all of it counts for more and
 *  more, up to six times more for a wreck. */
const SOUND_HULL = 0.6;
const HURT = 20;
/** An army or a passage waits for it: half the price. */
const AWAITED = 0.5;
/** A share of its hull worth warning its owner about. */
const WORTH_WARNING = 0.05;

/** A storm as the captains reckon with it. */
interface Storm {
  id: number;
  kind: WorldEventKind;
  info: WorldEventInfo;
  /** Where its centre is as it strikes, and how it moves (tiles a tick). */
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  warnAt: number;
  startAt: number;
  endAt: number;
}

const NONE: readonly Storm[] = [];
/** Those of the present tick: every ship asks. */
const forecasts = new WeakMap<
  Game,
  { tick: number; last: ActiveWorldEvent; storms: readonly Storm[] }
>();

/** A merchant in its port or a boat on its beach: no storm harms it there. */
export function isSheltered(mg: Game, ship: Unit): boolean {
  return (
    (ship.type() === UnitType.TradeShip ||
      ship.type() === UnitType.TransportShip) &&
    mg.isLand(ship.tile())
  );
}

/** Those announced or raging: none most of the time. */
export function stormsAtSea(mg: Game): readonly Storm[] {
  const events = worldEvents(mg);
  if (events.length === 0) return NONE;
  const tick = mg.ticks();
  const last = events[events.length - 1];
  const known = forecasts.get(mg);
  if (known?.tick === tick && known.last === last) return known.storms;
  const storms = events
    .filter((e) => STORMS.has(e.kind) && tick < e.endAt)
    .map((e) => asStorm(mg, e));
  forecasts.set(mg, { tick, last, storms });
  return storms;
}

function asStorm(mg: Game, e: ActiveWorldEvent): Storm {
  const { id, kind, tile, radius, warnAt, startAt, endAt } = e;
  const x = mg.x(tile);
  const y = mg.y(tile);
  const to = e.to ?? tile;
  // By the short way round, as eventCentre() has it.
  const w = mg.width();
  let dx = mg.x(to) - x;
  if (dx > w / 2) dx -= w;
  else if (dx < -w / 2) dx += w;
  const lasts = endAt - startAt;
  return {
    id,
    kind,
    info: WORLD_EVENTS[kind],
    x,
    y,
    vx: dx / lasts,
    vy: (mg.y(to) - y) / lasts,
    radius,
    warnAt,
    startAt,
    endAt,
  };
}

/** Whether it reaches that place at that tick. */
function reaches(s: Storm, x: number, y: number, tick: number, room: number) {
  if (tick < s.startAt || tick >= s.endAt) return false;
  const gone = tick - s.startAt;
  const dx = x - (s.x + s.vx * gone);
  const dy = y - (s.y + s.vy * gone);
  const r = s.radius + room;
  return dx * dx + dy * dy <= r * r;
}

/** Whether it passes over that place at any time from `since` on. */
function sweeps(s: Storm, x: number, y: number, since: number, room: number) {
  const from = Math.max(0, since - s.startAt);
  const to = s.endAt - s.startAt;
  if (from >= to) return false;
  const vv = s.vx * s.vx + s.vy * s.vy;
  // When its centre comes closest.
  let gone = from;
  if (vv > 0) {
    const nearest = ((x - s.x) * s.vx + (y - s.y) * s.vy) / vv;
    gone = Math.min(to, Math.max(from, nearest));
  }
  const dx = x - (s.x + s.vx * gone);
  const dy = y - (s.y + s.vy * gone);
  const r = s.radius + room;
  return dx * dx + dy * dy <= r * r;
}

/** A ship on its way, as it weighs the storms. */
export interface Voyage {
  /** Tiles a tick. */
  pace: number;
  /** A person sent it there: it neither waits nor is told to. */
  ordered?: boolean;
  /** As in WaterPathFinder.next(). */
  avoidTollsOf?: Player | null;
}

/** What it did about them: null when there was nothing new to weigh. */
export type Course = "clear" | "round" | "wait" | "through" | null;

/** What a way costs a ship: in all (ticks), and of that to the sea. */
interface Reckoning {
  cost: number;
  toll: number;
  /** The share of its hull, or of its soldiers, that the sea takes. */
  lost: number;
}

interface Wait {
  /** Its place on the route. */
  i: number;
  until: number;
}

class Captain {
  /** How long the voyage of a merchant is (tiles). */
  private trip = 0;

  constructor(
    private readonly mg: Game,
    private readonly ship: Unit,
    private readonly way: WaterPathFinder,
    private readonly storms: readonly Storm[],
    private readonly voyage: Voyage,
  ) {}

  /** The last tick any of them matters. */
  private get over(): number {
    let end = 0;
    for (const s of this.storms) end = Math.max(end, s.endAt);
    return end;
  }

  /**
   * What the sea takes from a ship that follows `route` from now on. With
   * `stays`, it then lies at the end of it until all is over.
   */
  private reckon(
    route: ArrayLike<TileRef>,
    late = 0,
    wait: Wait | null = null,
    stays = false,
  ): Reckoning {
    const { mg, ship, storms, over } = this;
    const { pace } = this.voyage;
    const width = mg.width();
    const last = route.length - 1;
    const step = LOOK_TILES / pace;
    /** What is left of its cargo or its soldiers, or what its hull loses. */
    let left = 1;
    let damage = 0;
    const suffers = (x: number, y: number, tick: number) => {
      for (const s of storms) {
        if (!reaches(s, x, y, tick, EDGE)) continue;
        const { info } = s;
        if (ship.type() === UnitType.TradeShip) {
          left *= 1 - step / 10 / info.tradeShipLossOdds!;
        } else if (ship.type() === UnitType.TransportShip) {
          left *= 1 - (step / 10) * info.transportLoss!;
        } else {
          damage += (step / 10) * info.shipDamage!;
        }
      }
    };
    const now = mg.ticks();
    let tick = now;
    for (let i = 0; i <= last; i += LOOK_TILES) {
      tick = now + i / pace;
      if (wait !== null && i > wait.i) tick += wait.until - now - wait.i / pace;
      if (tick >= over) break;
      suffers(route[i] % width, (route[i] / width) | 0, tick);
    }
    if (stays && last >= 0) {
      const [x, y] = [route[last] % width, (route[last] / width) | 0];
      while ((tick += step) < over) suffers(x, y, tick);
    }
    return this.worth(late, left, damage);
  }

  /** The same in ticks, `late` of them lost already. */
  private worth(late: number, left: number, damage: number): Reckoning {
    const { ship } = this;
    const lost = 1 - left;
    if (ship.type() === UnitType.TradeShip) {
      return priced(late, lost * CAUTION * (this.trip + MERCHANT_LOST), lost);
    }
    if (ship.type() === UnitType.TransportShip) {
      const full = ship.troops() / Math.max(1, ship.owner().troops());
      const care = 1 + Math.min(1, full / FULL_BOAT);
      return priced(late, lost * 100 * DROWNED * care, lost);
    }
    const whole = ship.maxHealth();
    // The weather alone sinks no ship of war.
    const hull = ship.health() / whole;
    const share = Math.min(
      damage / whole,
      Math.max(0, hull - WEATHER_HULL_FLOOR),
    );
    const after = hull - share;
    const care = 1 + Math.max(0, SOUND_HULL - after) * HURT;
    const haste = holdsAPlace(ship) ? AWAITED : 1;
    const toll = damage > 0 ? (RESPECT + share * HULL) * care * haste : 0;
    return { cost: late + toll, toll, lost: share };
  }

  /** The first and the last place on `route` where it is in that storm. */
  private meets(
    route: ArrayLike<TileRef>,
    s: Storm,
  ): [first: number, last: number] | null {
    const width = this.mg.width();
    const now = this.mg.ticks();
    let first = -1;
    let last = -1;
    for (let i = 0; i < route.length; i += LOOK_TILES) {
      const tick = now + i / this.voyage.pace;
      if (tick >= s.endAt) break;
      const y = (route[i] / width) | 0;
      if (!reaches(s, route[i] % width, y, tick, EDGE)) continue;
      if (first < 0) first = i;
      last = i;
    }
    return first < 0 ? null : [first, last];
  }

  weigh(here: TileRef, dst: TileRef, route: ArrayLike<TileRef>): Course {
    const { way, ship, storms } = this;
    const { ordered = false } = this.voyage;
    const known = lastOf(storms);
    // Never told in a game saved long ago: what is left of it, then.
    this.trip = Math.max(ship.voyage(), route.length);
    const through = this.reckon(route);
    if (through.toll === 0) {
      way.weatherStorms(dst, known);
      if (ordered) this.warnOf(this.reckon(route, 0, null, true));
      return "clear";
    }
    let best = through;
    let round: Uint32Array | null = null;
    for (const s of storms) {
      const old = round ?? route;
      const found = this.roundIt(old, s, best.cost - WORTH_TURNING, route);
      if (found === null) continue;
      ({ round, best } = found);
    }
    let wait: Wait | null = null;
    // Its owner is waiting for it, not for the weather.
    if (!ordered && best.cost > WORTH_WAITING) {
      const found = this.lieShortOf(route, best.cost - WORTH_WAITING);
      if (found !== null) ({ wait, best } = found);
    }
    if (wait !== null) {
      const at = route[wait.i];
      way.weatherStorms(dst, known, { wait: { at, until: wait.until } });
      if (ship.type() === UnitType.TransportShip) this.tell("boat_waits");
      return "wait";
    }
    const sails = round ?? route;
    way.weatherStorms(dst, known, round === null ? {} : { route: round });
    if (ordered) this.warnOf(this.reckon(sails, 0, null, true));
    else if (ship.type() === UnitType.TransportShip) this.warnOf(best);
    return round === null ? "through" : "round";
  }

  // ---- Round it ------------------------------------------------------------

  /** The best way round `s`, cheaper than `limit`; null without any. */
  private roundIt(
    route: ArrayLike<TileRef>,
    s: Storm,
    limit: number,
    old: ArrayLike<TileRef>,
  ): { round: Uint32Array; best: Reckoning } | null {
    const met = this.meets(route, s);
    if (met === null) return null;
    let round: Uint32Array | null = null;
    let best: Reckoning | null = null;
    /** Whether it keeps it: with nothing left to fear on that side. */
    const weighs = (way: Uint32Array | null): boolean => {
      if (way === null) return false;
      const late = (way.length - old.length) / this.voyage.pace;
      const now = this.reckon(way, late);
      if (now.cost < (best?.cost ?? limit)) {
        round = way;
        best = now;
      }
      return now.toll === 0;
    };
    for (const side of [1, -1]) {
      let isClear = false;
      let isWater = false;
      for (const reach of REACHES) {
        for (const swing of SWINGS) {
          const way = this.curve(route, s, met, side * swing, reach);
          if (way === null) break; // Wider, it only meets more land.
          isWater = true;
          if ((isClear = weighs(way))) break;
        }
        if (isClear) break;
      }
      if (isWater) continue;
      // Islands on that side: from strait to strait, as ships find their way.
      weighs(this.legs(route, s, met, side));
    }
    return round === null || best === null ? null : { round, best };
  }

  /** Where the storm is when a ship on `route` is in the middle of it, seen
   *  from the straight line between two places of that route. */
  private abeam(
    route: ArrayLike<TileRef>,
    s: Storm,
    met: readonly [number, number],
    reach: number,
  ) {
    const { mg } = this;
    const width = mg.width();
    const far = Math.round(reach * s.radius);
    let a = Math.max(0, met[0] - far);
    let b = Math.min(route.length - 1, met[1] + far);
    // A port or a beach is ashore: the curve is from the water off it.
    while (a < b && !this.isOpen(route[a])) a++;
    while (b > a && !this.isOpen(route[b])) b--;
    const [ax, ay] = [route[a] % width, (route[a] / width) | 0];
    const [bx, by] = [route[b] % width, (route[b] / width) | 0];
    const length = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
    if (length < 2) return null;
    const ux = (bx - ax) / length;
    const uy = (by - ay) / length;
    const tick = mg.ticks() + (met[0] + met[1]) / 2 / this.voyage.pace;
    const gone = Math.min(s.endAt, Math.max(s.startAt, tick)) - s.startAt;
    const cx = s.x + s.vx * gone - ax;
    const cy = s.y + s.vy * gone - ay;
    return {
      a,
      b,
      ax,
      ay,
      ux,
      uy,
      length,
      /** Along that line, and off it: positive to its right. */
      along: cx * ux + cy * uy,
      off: cy * ux - cx * uy,
    };
  }

  /** `route`, swung out once to that side of the storm; null when there is
   *  land, ice or a foreign gun there. */
  private curve(
    route: ArrayLike<TileRef>,
    s: Storm,
    met: readonly [number, number],
    side: number,
    reach: number,
  ): Uint32Array | null {
    const { mg } = this;
    const line = this.abeam(route, s, met, reach);
    if (line === null) return null;
    const { a, b, ax, ay, ux, uy, length } = line;
    // How far off the line it is at its widest, and where.
    const clear = line.off + side * (s.radius + SEA_ROOM);
    const swing = side > 0 ? Math.max(0, clear) : Math.min(0, clear);
    const top = Math.min(0.8, Math.max(0.2, line.along / length));
    const steps = Math.ceil((length + 2 * Math.abs(swing)) * 1.2);
    const tiles: TileRef[] = [route[a]];
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const on = t < top ? t / top : (1 - t) / (1 - top);
      const out = swing * on * on * (3 - 2 * on);
      const x = Math.round(ax + ux * length * t - uy * out);
      const y = Math.round(ay + uy * length * t + ux * out);
      if (!mg.isValidCoord(x, y)) return null;
      const tile = mg.ref(x, y);
      const before = tiles[tiles.length - 1];
      if (tile === before) continue;
      // One side of a tile after the other, as on any other route: across the
      // corner, a ship would go faster.
      if (mg.x(before) !== x && mg.y(before) !== y) {
        const corner = mg.ref(x, mg.y(before));
        if (!this.isOpen(corner)) return null;
        tiles.push(corner);
      }
      if (tile !== route[b] && !this.isOpen(tile)) return null;
      tiles.push(tile);
    }
    if (this.guns(tiles) > this.guns(slice(route, a, b))) return null;
    return joined(route, a, b, tiles);
  }

  /** By the water beside the storm on that side, by the usual ways there. */
  private legs(
    route: ArrayLike<TileRef>,
    s: Storm,
    met: readonly [number, number],
    side: number,
  ): Uint32Array | null {
    const { mg, way } = this;
    const line = this.abeam(route, s, met, REACHES[1]);
    if (line === null) return null;
    const { a, b, ax, ay, ux, uy, along } = line;
    const off = line.off + side * (s.radius + SEA_ROOM);
    const x = Math.round(ax + ux * along - uy * off);
    const y = Math.round(ay + uy * along + ux * off);
    if (!mg.isValidCoord(x, y)) return null;
    const by = waterClearOf(
      mg,
      mg.ref(x, y),
      mg.getWaterComponent(route[a]),
      (tile) =>
        mg.isClosedWater(tile) ||
        reaches(
          s,
          mg.x(tile),
          mg.y(tile),
          mg.ticks() + (met[0] + met[1]) / 2 / this.voyage.pace,
          EDGE,
        ),
    );
    if (by === null) return null;
    const owner = this.ship.owner();
    const there = way.findPath(route[a], by, owner);
    if (there === null) return null;
    const back = way.findPath(by, route[b], owner);
    if (back === null) return null;
    return joined(route, a, b, [...there, ...back.slice(1)]);
  }

  /** Open sea, a tile off any coast at the least. */
  private isOpen(tile: TileRef): boolean {
    const { mg } = this;
    return mg.isWater(tile) && !mg.isShoreline(tile) && !mg.isClosedWater(tile);
  }

  /** How much of it lies under foreign guns. */
  private guns(route: ArrayLike<TileRef>): number {
    const owner = this.ship.owner();
    let under = 0;
    for (let i = 0; i < route.length; i += LOOK_TILES) {
      if (underCoastalGuns(this.mg, owner, route[i])) under++;
    }
    return under;
  }

  // ---- Wait for it to pass -------------------------------------------------

  /**
   * The last place on its way that no storm will touch, and when to go on from
   * there: null when it comes to more than `limit`, or with no such place.
   */
  private lieShortOf(
    route: ArrayLike<TileRef>,
    limit: number,
  ): { wait: Wait; best: Reckoning } | null {
    const { mg, storms, over } = this;
    const { pace } = this.voyage;
    const now = mg.ticks();
    let first = Infinity;
    for (const s of storms) {
      first = Math.min(first, this.meets(route, s)?.[0] ?? Infinity);
    }
    if (first === Infinity) return null;
    const isSafe = (i: number) =>
      (i === 0 && isSheltered(mg, this.ship)) ||
      (!underCoastalGuns(mg, this.ship.owner(), route[i]) &&
        storms.every(
          (s) =>
            !sweeps(
              s,
              mg.x(route[i]),
              mg.y(route[i]),
              now + i / pace,
              SEA_ROOM,
            ),
        ));
    let i = first;
    while (i > 0 && !isSafe(i)) i = Math.max(0, i - LOOK_TILES);
    if (!isSafe(i)) return null;
    let found: { wait: Wait; best: Reckoning } | null = null;
    const there = now + Math.ceil(i / pace);
    for (let until = there + WAIT_STEP; ; until += WAIT_STEP) {
      const late = until - there;
      if (late >= (found?.best.cost ?? limit)) break;
      const wait = { i, until };
      const best = this.reckon(route, late, wait);
      if (best.cost < (found?.best.cost ?? limit)) found = { wait, best };
      if (best.toll === 0 || until >= over) break;
    }
    return found;
  }

  // ---- What its owner is told ----------------------------------------------

  /** Obeyed all the same, a person knows what their order costs. */
  private warnOf({ lost }: Reckoning): void {
    if (lost < WORTH_WARNING) return;
    const isBoat = this.ship.type() === UnitType.TransportShip;
    this.tell(isBoat ? "boat_through" : "ship_through");
  }

  private tell(news: News): void {
    tellOwner(this.mg, this.ship, this.storms, news);
  }
}

/** The sea took `price` from a ship `late` by as much. */
function priced(late: number, price: number, lost: number): Reckoning {
  const toll = price > 0 ? price + RESPECT : 0;
  return { cost: late + toll, toll, lost };
}

/** The highest number among them: ids go up as they are announced. */
function lastOf(storms: readonly Storm[]): number {
  let last = -1;
  for (const s of storms) last = Math.max(last, s.id);
  return last;
}

function slice(
  route: ArrayLike<TileRef>,
  a: number,
  b: number,
): ArrayLike<TileRef> {
  return Array.prototype.slice.call(route, a, b + 1);
}

/** `route` with its tiles a..b replaced by `by`. */
function joined(
  route: ArrayLike<TileRef>,
  a: number,
  b: number,
  by: readonly TileRef[],
): Uint32Array {
  const out = new Uint32Array(a + by.length + route.length - b - 1);
  for (let i = 0; i < a; i++) out[i] = route[i];
  out.set(by, a);
  for (let i = b + 1, n = a + by.length; i < route.length; i++) {
    out[n++] = route[i];
  }
  return out;
}

/** What a person is told of their ships: in a storm, in a hurricane. */
const NEWS = {
  ship_through: [
    "events_display.ship_through_storm",
    "events_display.ship_through_hurricane",
  ],
  ships_aside: [
    "events_display.ships_aside_storm",
    "events_display.ships_aside_hurricane",
  ],
  boat_through: [
    "events_display.boat_through_storm",
    "events_display.boat_through_hurricane",
  ],
  boat_waits: [
    "events_display.boat_waits_storm",
    "events_display.boat_waits_hurricane",
  ],
} as const;
type News = keyof typeof NEWS;
/** What people were told already: for their screens only, never saved. */
const told = new WeakMap<Game, Set<string>>();

/** Once for a whole fleet, however often its ships look at the weather. */
function tellOwner(
  mg: Game,
  ship: Unit,
  storms: readonly Storm[],
  news: News,
): void {
  const owner = ship.owner();
  if (owner.type() !== PlayerType.Human) return;
  let words = told.get(mg);
  if (words === undefined) told.set(mg, (words = new Set()));
  const key = `${owner.smallID()}:${lastOf(storms)}:${news}`;
  if (words.has(key)) return;
  words.add(key);
  const isHurricane = storms.some((s) => s.kind === WorldEventKind.Hurricane);
  mg.displayMessage(
    NEWS[news][isHurricane ? 1 : 0],
    MessageType.UNIT_DESTROYED,
    owner.id(),
    undefined,
    undefined,
    ship.id(),
  );
}

/**
 * A ship at `here`, about to go on along the route that `way` follows to
 * `dst`, weighs the storms it doesn't know of yet. What it decides is kept by
 * `way`, which has it lie still where it should wait.
 */
export function weighStorms(
  mg: Game,
  ship: Unit,
  way: WaterPathFinder,
  here: TileRef,
  dst: TileRef,
  voyage: Voyage,
): Course {
  const storms = stormsAtSea(mg);
  if (storms.length === 0 || way.lastStorm(dst) >= lastOf(storms)) return null;
  let route = way.routeAhead(here, dst);
  if (route === null && isSheltered(mg, ship)) {
    // Before it leaves, while it can still stay.
    way.setOut(here, dst, voyage.avoidTollsOf);
    route = way.routeAhead(here, dst);
  }
  if (route === null) return null;
  return new Captain(mg, ship, way, storms, voyage).weigh(here, dst, route);
}

/** Ships on these missions hold their place, unless they are hurt. */
const HOLDING_ORDERS: ReadonlySet<string> = new Set([
  "support",
  "land",
  "hold",
]);

/**
 * Where a ship keeps station for now: `station` itself, or the closest water
 * that the storm on its way there spares, until it has passed.
 */
export function stormStation(mg: Game, ship: Unit, station: TileRef): TileRef {
  const storms = stormsAtSea(mg);
  if (storms.length === 0) return station;
  const now = mg.ticks();
  const [x, y] = [mg.x(station), mg.y(station)];
  const over = storms.filter((s) => sweeps(s, x, y, now, EDGE));
  if (over.length === 0 || holdsOn(ship, over)) return station;
  // Clear of its whole path: the same water as long as it lasts.
  const shelter = waterClearOf(
    mg,
    station,
    mg.getWaterComponent(ship.tile()),
    (tile) =>
      mg.isClosedWater(tile) ||
      underCoastalGuns(mg, ship.owner(), tile) ||
      storms.some((s) => sweeps(s, mg.x(tile), mg.y(tile), 0, SEA_ROOM)),
  );
  if (shelter === null || shelter === station) return station;
  tellOwner(mg, ship, over, "ships_aside");
  return shelter;
}

/** Whether it is on a mission that needs it to be there. */
function holdsAPlace(ship: Unit): boolean {
  const mission = missionOf(ship);
  return mission !== null && HOLDING_ORDERS.has(mission.order);
}

/** Sent there by a person with the storm in sight, or on a mission that needs
 *  it and sound. */
function holdsOn(ship: Unit, storms: readonly Storm[]): boolean {
  if (
    ship.owner().type() === PlayerType.Human &&
    storms.some((s) => ship.orderedAt() >= s.warnAt)
  ) {
    return true;
  }
  return holdsAPlace(ship) && ship.health() >= ship.maxHealth() * SOUND_HULL;
}

/** Whether a storm passes over that water, now or later. */
export function isInStormPath(mg: Game, tile: TileRef): boolean {
  const storms = stormsAtSea(mg);
  if (storms.length === 0) return false;
  const now = mg.ticks();
  return storms.some((s) => sweeps(s, mg.x(tile), mg.y(tile), now, EDGE));
}
