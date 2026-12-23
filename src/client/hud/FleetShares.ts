import {
  FLEET_TYPES,
  type FleetCount,
  type FleetMissionStatus,
  type FleetOrder,
} from "@sovnation/engine-api/game/Fleets";
import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import type { GameEvent } from "@sovnation/shared/EventBus";
import { SendFleetIntentEvent } from "../Transport";
import type { GameView, PlayerView, UnitView } from "../view";

/**
 * SovNation: who does what in my fleet, as "Ma flotte" (layers/FleetPanel.ts)
 * draws it: one part of a bar for each mission, and one for the ships that are
 * free. Moving a cut between two parts, or a plus and a minus, only changes
 * how many ships of each kind a mission has: which ones go is for the engine
 * (fleet/Crew.ts), the nearest and soundest first.
 */

/** The ships that are of use to each order, warships first. */
export const CREWS: Record<FleetOrder, readonly boolean[]> = {
  send: [true, true, true],
  support: [true, true, true],
  land: [true, true, true],
  // From under the water, nobody stops merchants.
  hold: [true, false, true],
  // Carriers have better to do than run after ships.
  hunt: [true, true, false],
};

/** An order somebody is about to give, in the wheel. */
export interface FleetPlan {
  order: FleetOrder;
  place: TileRef;
  ships: FleetCount;
}

export interface FleetPart {
  /** Null for the free ships... */
  mission: FleetMissionStatus | null;
  /** ...and for those that such an order would take. */
  plan?: FleetPlan;
  /** The ships it has, of each kind... */
  has: FleetCount;
  /** ...and those it should have: more, once some were sunk. */
  wanted: FleetCount;
}

export const shipsIn = (count: FleetCount) => count[0] + count[1] + count[2];

/** All my ships that take orders. */
export function fleetOf(me: PlayerView): UnitView[] {
  return me
    .units(...FLEET_TYPES)
    .filter((ship) => ship.isActive() && !ship.isUnderConstruction());
}

/**
 * `n` ships among those there are, of each kind as many as its due. What is
 * left goes to the largest remainders, warships first when they are equal.
 */
export function apportion(has: readonly number[], n: number): FleetCount {
  const all = has.reduce((a, b) => a + b, 0);
  const wanted = Math.min(all, n);
  if (wanted <= 0) return [0, 0, 0];
  const due = has.map((count) => (count * wanted) / all);
  const crew = due.map(Math.floor);
  const left = wanted - crew.reduce((a, b) => a + b, 0);
  due
    .map((count, i) => ({ i, rest: count - crew[i] }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i)
    .slice(0, left)
    .forEach(({ i }) => crew[i]++);
  return crew as FleetCount;
}

/** What was asked of a mission, until the engine says it is so. */
export interface Asked {
  ships: FleetCount;
  /** Given up on from this tick on. */
  until: number;
}

/** The parts of the bar, in the order the missions were given; the free ships
 *  come last, always, even when there is none. */
export function fleetParts(
  game: GameView,
  me: PlayerView,
  asked: ReadonlyMap<number, Asked> = new Map(),
): FleetPart[] {
  const kind = (ship: UnitView) =>
    (FLEET_TYPES as readonly string[]).indexOf(ship.type());
  const free: FleetCount = [0, 0, 0];
  const on = new Map<number, FleetCount>();
  const where = new Map<number, number>();
  const missions = me.fleetMissions();
  for (const m of missions) {
    on.set(m.id, [0, 0, 0]);
    for (const ship of m.ships) where.set(ship, m.id);
  }
  for (const ship of fleetOf(me)) {
    const count = on.get(where.get(ship.id()) ?? -1) ?? free;
    count[kind(ship)]++;
  }
  const parts = missions.map((mission): FleetPart => {
    const has = on.get(mission.id)!;
    const ask = asked.get(mission.id);
    if (ask === undefined || game.ticks() >= ask.until) {
      return { mission, has, wanted: mission.wanted };
    }
    // On the screen, what was asked is done at once.
    const now = has.map((n, i) => {
      const next = Math.min(ask.ships[i], n + free[i]);
      free[i] += n - next;
      return next;
    }) as FleetCount;
    return { mission, has: now, wanted: ask.ships };
  });
  return [...parts, { mission: null, has: free, wanted: free }];
}

/** The ships of `from` that are of use to `to`. */
function useful(from: FleetPart, to: FleetPart): number[] {
  const crew = to.mission === null ? null : CREWS[to.mission.order];
  return from.has.map((n, i) => (crew === null || crew[i] ? n : 0));
}

export interface Slide {
  from: FleetPart;
  to: FleetPart;
  moved: FleetCount;
}

/**
 * The cut after part `cut` moved by `ships`, to the right when positive: the
 * part on its left takes them from the one on its right. As many as can.
 */
export function slide(
  parts: readonly FleetPart[],
  cut: number,
  ships: number,
): Slide | null {
  const left = parts[cut];
  const right = parts[cut + 1];
  if (left === undefined || right === undefined || ships === 0) return null;
  const [to, from] = ships > 0 ? [left, right] : [right, left];
  const moved = apportion(useful(from, to), Math.abs(ships));
  return shipsIn(moved) === 0 ? null : { from, to, moved };
}

/** The same parts once that is done. */
export function slid(parts: readonly FleetPart[], s: Slide | null) {
  if (s === null) return [...parts];
  const by = (part: FleetPart, sign: number): FleetPart => {
    const has = part.has.map((n, i) => n + sign * s.moved[i]) as FleetCount;
    return { ...part, has, wanted: part.mission === null ? has : part.wanted };
  };
  return parts.map((p) =>
    p === s.to ? by(p, 1) : p === s.from ? by(p, -1) : p,
  );
}

/**
 * The parts once that order is given. As the engine does, it takes the free
 * ships first, then those merely sent somewhere, then the other missions'.
 */
export function withPlan(
  parts: readonly FleetPart[],
  plan: FleetPlan,
): FleetPart[] {
  const left = [...plan.ships] as FleetCount;
  const rank = ({ mission }: FleetPart) =>
    mission === null ? 0 : mission.order === "send" ? 1 : 2;
  const after = new Map<FleetPart, FleetPart>();
  for (const part of [...parts].sort((a, b) => rank(a) - rank(b))) {
    const has = part.has.map((n, i) => {
      const taken = Math.min(n, left[i]);
      left[i] -= taken;
      return n - taken;
    }) as FleetCount;
    after.set(part, { ...part, has, wanted: has });
  }
  const has = plan.ships.map((n, i) => n - left[i]) as FleetCount;
  const now = parts.map((p) => after.get(p)!);
  now.splice(now.length - 1, 0, { mission: null, plan, has, wanted: has });
  return now;
}

export interface Change {
  id: number;
  ships: FleetCount;
}

/** What to ask of the engine for that. Those that leave go first: they are
 *  free when the other mission looks for ships. */
export function changesFor({ from, to, moved }: Slide): Change[] {
  const changes: Change[] = [];
  if (from.mission !== null) {
    changes.push({
      id: from.mission.id,
      ships: from.has.map((n, i) => n - moved[i]) as FleetCount,
    });
  }
  if (to.mission !== null) {
    const { has, wanted } = to;
    changes.push({
      id: to.mission.id,
      ships: has.map((n, i) => Math.max(wanted[i], n + moved[i])) as FleetCount,
    });
  }
  return changes;
}

/** One ship of a kind more or less for a mission; null when there is none. */
export function step(
  parts: readonly FleetPart[],
  part: FleetPart,
  kind: number,
  by: 1 | -1,
): Change | null {
  if (part.mission === null) return null;
  const next = part.has[kind] + by;
  if (next < 0) return null;
  // One that is free, or else on another mission.
  const other = parts.some((p) => p !== part && p.has[kind] > 0);
  if (by > 0 && (!other || !CREWS[part.mission.order][kind])) return null;
  const ships = [...part.has] as FleetCount;
  ships[kind] = next;
  return { id: part.mission.id, ships };
}

/** The ships that a mission lacks, of each kind. */
export function missing({ has, wanted }: FleetPart): FleetCount {
  return wanted.map((n, i) => Math.max(0, n - has[i])) as FleetCount;
}

export function changeEvent({ id, ships }: Change): SendFleetIntentEvent {
  const [warships, submarines, carriers] = ships;
  return new SendFleetIntentEvent({
    type: "fleet_change",
    id,
    warships,
    submarines,
    carriers,
  });
}

/** "Ma flotte" opens on that mission, or as it was left. */
export class ShowFleetEvent implements GameEvent {
  constructor(public readonly mission: number | null = null) {}
}

/** The order the wheel is aimed at, null when it is aimed at none: the bar and
 *  the map show what it would change. */
export class FleetPlannedEvent implements GameEvent {
  constructor(public readonly plan: FleetPlan | null) {}
}

/** The mission the player is looking at in the panel, null for none: the map
 *  shows where it is (FleetMapController). */
export class FleetPointedEvent implements GameEvent {
  constructor(public readonly mission: number | null) {}
}
