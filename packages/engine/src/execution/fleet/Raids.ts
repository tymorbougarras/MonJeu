import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  COASTAL_STRIP_WIDTH,
  coastalBatteryRange,
} from "@sovnation/engine-lib/game/CoastalBattery";
import {
  SUB_CLOSE_RANGE,
  submarinesNeeded,
} from "@sovnation/engine-lib/game/SeaRules";
import type { FleetMission, Raid } from "../../game/Fleet";
import type { Game, Player, Unit } from "../../game/Game";
import { mayClose } from "../utils/Siege";
import { whoHears } from "../utils/Sonar";
import { isFit } from "./Crew";
import { isOpenWater, openWaterNear } from "./Waters";

/**
 * SovNation: what the submarines of a mission against a country do. First the
 * coastal guns that cover the water its ships have to be in, one submarine
 * each and two for a fortress: the fleet comes through once they are silent.
 * Then the ports, one each, the greatest first. Those that have nothing to
 * hold stay with the fleet.
 */

/** How far off a building a submarine lies, short of what it closes it from,
 *  and far enough from the coast to get away. */
const FAR = SUB_CLOSE_RANGE - 6;
const NEAR = 18;
/** The places looked at are this far apart (tiles). */
const GRID = 3;
/** Ships that wait for a gun to be silenced lie this far beyond its reach... */
const MARGIN = 6;
/** ...in water looked for this far from there (tiles), this far apart. */
const CLEAR_WITHIN = 100;
const CLEAR_GRID = 4;

/** From how far a gun fires at ships that shell its coast. */
export function gunReach(gun: Unit): number {
  return coastalBatteryRange(gun.level()) + COASTAL_STRIP_WIDTH;
}

/** The guns of `foe`, silent or not, that reach the water around `place`. */
function gunsOver(mg: Game, foe: Player, place: TileRef): Unit[] {
  return foe
    .units(UnitType.CoastalBattery)
    .map((gun) => ({ gun, d: mg.euclideanDistSquared(gun.tile(), place) }))
    .filter(({ gun, d }) => d <= gunReach(gun) ** 2)
    .sort((a, b) => a.d - b.d || a.gun.id() - b.gun.id())
    .map(({ gun }) => gun);
}

/** What the submarines `subs` of a mission each hold: those that already do
 *  go on, as long as it is of use. */
export function raidsOf(
  mg: Game,
  owner: Player,
  mission: Pick<FleetMission, "order" | "tile" | "place"> &
    Partial<Pick<FleetMission, "raids" | "holdsOff">>,
  foe: Player,
  subs: readonly Unit[],
  /** Whether ships that the guns can hit go there too. */
  hasShips: boolean,
): Raid[] {
  if (subs.length === 0) return [];
  const guns = hasShips
    ? gunsOver(
        mg,
        foe,
        mission.order === "land"
          ? mission.tile
          : (mission.holdsOff?.goal ?? mission.place),
      ).filter((gun) => mayClose(mg, owner, gun))
    : [];
  const covers = foe.units(UnitType.CoastalBattery).filter((g) => g.isActive());
  const isCovered = (port: Unit) =>
    covers.some(
      (g) =>
        !guns.includes(g) &&
        mg.euclideanDistSquared(g.tile(), port.tile()) <= gunReach(g) ** 2,
    );
  const ports = foe
    .units(UnitType.Port)
    .filter((p) => mayClose(mg, owner, p))
    .map((port) => ({ port, covered: isCovered(port) ? 1 : 0 }))
    .sort(
      (a, b) =>
        a.covered - b.covered ||
        b.port.level() - a.port.level() ||
        a.port.id() - b.port.id(),
    )
    .map(({ port }) => port);

  const raids: Raid[] = [];
  const free = new Map(subs.map((s) => [s.id(), s]));
  const now = mission.raids ?? [];
  const take = (building: Unit): boolean => {
    const needed = submarinesNeeded(building.type(), building.level());
    const on = now.filter(
      (r) => r.building === building.id() && free.has(r.ship),
    );
    const sent = on.slice(0, needed);
    if (sent.length < needed) {
      const near = [...free.values()]
        .filter((s) => !on.some((r) => r.ship === s.id()))
        .map((sub) => ({
          sub,
          // Better one that holds nothing yet.
          busy: now.some((r) => r.ship === sub.id()) ? 1 : 0,
          d: mg.euclideanDistSquared(sub.tile(), building.tile()),
        }))
        .sort(
          (a, b) => a.busy - b.busy || a.d - b.d || a.sub.id() - b.sub.id(),
        );
      for (const { sub } of near) {
        if (sent.length === needed) break;
        const post = raidPost(mg, sub, building);
        if (post === null) continue;
        sent.push({ ship: sub.id(), building: building.id(), post });
      }
    }
    if (sent.length < needed) return false;
    for (const raid of sent) {
      free.delete(raid.ship);
      raids.push(raid);
    }
    return true;
  };
  for (const building of [...guns, ...ports]) {
    if (free.size === 0) break;
    take(building);
  }
  return raids;
}

/**
 * Sends the submarines of `mission` to what they each hold. Before the others
 * are sent to its place (sendCrew), which these don't join.
 */
export function sendSubmarines(
  mg: Game,
  owner: Player,
  mission: FleetMission,
  foe: Player,
  crew: readonly Unit[],
): void {
  const subs = crew.filter((s) => s.type() === UnitType.Submarine);
  const before = mission.raids ?? [];
  if (subs.length === 0) {
    if (before.length > 0) mission.raids = undefined;
    return;
  }
  const hasShips = mission.order === "land" || subs.length < crew.length;
  const fit = subs.filter(isFit);
  const raids = raidsOf(mg, owner, mission, foe, fit, hasShips);
  mission.raids = raids.length === 0 ? undefined : raids;
  for (const sub of fit) {
    const raid = raids.find((r) => r.ship === sub.id());
    const was = before.find((r) => r.ship === sub.id());
    if (raid === undefined) {
      // Nothing left for it: it joins the others.
      if (was !== undefined) untell(mission, sub);
      continue;
    }
    const isNew = was?.building !== raid.building;
    const isTold = mission.told.includes(sub.id());
    if (!isTold) mission.told.push(sub.id());
    if (isTold && !isNew) continue;
    sub.updateWarshipState({ patrolTile: raid.post });
    sub.setTargetTile(undefined);
    sub.noteOrder();
  }
}

function untell(mission: FleetMission, ship: Unit): void {
  mission.told = mission.told.filter((id) => id !== ship.id());
}

/** Open water off `building`, where nobody hears the submarine if there is
 *  such a place: the nearest to it. */
function raidPost(mg: Game, sub: Unit, building: Unit): TileRef | null {
  const sea = mg.getWaterComponent(sub.tile());
  if (
    building.type() === UnitType.Port &&
    (sea === null || !mg.hasWaterComponent(building.tile(), sea))
  ) {
    return null;
  }
  const x0 = mg.x(building.tile());
  const y0 = mg.y(building.tile());
  const spots: { tile: TileRef; d: number }[] = [];
  for (let dy = -FAR; dy <= FAR; dy += GRID) {
    for (let dx = -FAR; dx <= FAR; dx += GRID) {
      const r2 = dx * dx + dy * dy;
      if (r2 < NEAR * NEAR || r2 > FAR * FAR) continue;
      if (!mg.isValidCoord(x0 + dx, y0 + dy)) continue;
      const tile = mg.ref(x0 + dx, y0 + dy);
      if (!isOpenWater(mg, tile, sea)) continue;
      spots.push({ tile, d: mg.euclideanDistSquared(tile, sub.tile()) });
    }
  }
  spots.sort((a, b) => a.d - b.d || a.tile - b.tile);
  const quiet = spots.find(({ tile }) => whoHears(mg, tile, sub) === null);
  return (
    (quiet ?? spots[0])?.tile ??
    // Up an estuary or in a bay: as close as it gets.
    openWaterNear(mg, building.tile(), sea, FAR)
  );
}

/** The guns that submarines of `mission` are about to silence. */
export function gunsBeingSilenced(mg: Game, mission: FleetMission): Unit[] {
  const guns = new Set<Unit>();
  for (const raid of mission.raids ?? []) {
    const gun = mg.unit(raid.building);
    const sub = mg.unit(raid.ship);
    if (gun === undefined || sub === undefined || !isFit(sub)) continue;
    if (gun.type() !== UnitType.CoastalBattery) continue;
    if (gun.isActive() && !gun.isUnderConstruction()) guns.add(gun);
  }
  return [...guns];
}

/** Whether one of `guns` reaches a ship at `tile` that shells the coast. */
export function isUnderGuns(
  mg: Game,
  guns: readonly Unit[],
  tile: TileRef,
  margin = 0,
): boolean {
  return guns.some(
    (gun) =>
      mg.euclideanDistSquared(gun.tile(), tile) <=
      (gunReach(gun) + margin) ** 2,
  );
}

/** Open water out of the reach of `guns`, on the way from `from` to `goal`. */
export function waterClearOf(
  mg: Game,
  guns: readonly Unit[],
  from: TileRef,
  goal: TileRef,
): TileRef | null {
  const sea = mg.getWaterComponent(from);
  const x0 = mg.x(goal);
  const y0 = mg.y(goal);
  const far = (a: TileRef, b: TileRef) =>
    Math.sqrt(mg.euclideanDistSquared(a, b));
  let best: TileRef | null = null;
  let least = Infinity;
  for (let dy = -CLEAR_WITHIN; dy <= CLEAR_WITHIN; dy += CLEAR_GRID) {
    for (let dx = -CLEAR_WITHIN; dx <= CLEAR_WITHIN; dx += CLEAR_GRID) {
      if (!mg.isValidCoord(x0 + dx, y0 + dy)) continue;
      const tile = mg.ref(x0 + dx, y0 + dy);
      // The way there and on, and of two as long, the closer to the goal.
      const way = far(from, tile) + 1.5 * far(tile, goal);
      if (way >= least) continue;
      if (!isOpenWater(mg, tile, sea)) continue;
      if (isUnderGuns(mg, guns, tile, MARGIN)) continue;
      best = tile;
      least = way;
    }
  }
  return best;
}
