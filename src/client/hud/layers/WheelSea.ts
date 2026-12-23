import type {
  FleetMissionStatus,
  FleetOrder,
} from "@sovnation/engine-api/game/Fleets";
import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { PASSAGE_RANGE, passageAt } from "@sovnation/engine-lib/game/Passages";
import { DEFAULT_FLEET_ORDER } from "../../UIState";
import { translateText } from "../../Utils";
import type { PlayerView, UnitView } from "../../view";
import { BuildBarChangedEvent } from "../BuildCategories";
import { fleetOf, shipsIn } from "../FleetShares";
import { aimedTile, lookAt } from "../MapOrders";
import { type Refusal, truceRefusal } from "../Refusal";
import {
  aboutOrder,
  callOff,
  FLEET_LOOKS,
  fleetAsk,
  fleetDesk,
  fleetRefusal,
  forecastText,
  missionText,
  nearestPassage,
  orderFleet,
  passageName,
  shipsPicked,
  trip,
  tripTime,
} from "../SeaOrders";
import {
  armyShare,
  boatItem,
  buildItems,
  context,
  drawing,
  refused,
  Ring,
  text,
  type WheelItem,
  type WheelParams,
  type WheelShare,
} from "./WheelItems";
import { newSpot, type SeaSpot } from "./WheelSpot";

/**
 * SovNation: the five orders to the fleet in the wheel, and "Sink" on an
 * enemy ship. Each says beforehand which ships go, how long they take and
 * what it brings, or in a word under its icon why it can't be given.
 */
/** The rim at sea: how many of my ships the orders take. */
export function fleetShare(p: WheelParams): WheelShare | undefined {
  const { myPlayer: me, uiState: ui } = p;
  const all = fleetOf(me).length;
  if (all < 2) return undefined;
  const count = shipsPicked(me, ui);
  return {
    percent: (count / all) * 100,
    // Ship by ship, as long as they can be told apart on the rim.
    step: all <= 20 ? 100 / all : undefined,
    label: text("ships", { count }),
    title: text("share_ships"),
    tone: "sea",
    set: (percent) => {
      ui.fleetOrder = {
        ...(ui.fleetOrder ?? DEFAULT_FLEET_ORDER),
        percent: Math.round(percent),
      };
      p.eventBus.emit(new BuildBarChangedEvent());
    },
  };
}

/** One of the five orders, given at `tile`; or to sink `prey`, there. */
export function fleetItem(
  p: WheelParams,
  order: FleetOrder,
  tile: TileRef = p.tile,
  prey?: UnitView,
): WheelItem {
  const { game, myPlayer: me } = p;
  const ctx = context(p);
  const what = prey === undefined ? order : "sink";
  const ask = { ...fleetAsk(ctx, order, tile), prey: prey?.id() };
  const item: WheelItem = {
    id: `fleet_${what}`,
    icon: drawing(prey === undefined ? FLEET_LOOKS[order].icon : "sink"),
    tone: prey === undefined ? FLEET_LOOKS[order].tone : "war",
    label: text(`fleet_${what}`),
    title: titleOf(p, what, tile, prey),
    detail: aboutOrder(what),
    // A landing is about its soldiers: the engine is told how many.
    share: order === "land" ? armyShare(p, "sea") : fleetShare(p),
    run: () => orderFleet(ctx, ask),
  };
  if (prey?.isActive() === false) {
    return { ...item, off: text("fleet_prey_gone"), calm: true };
  }
  const fleet = fleetOf(me).length;
  if (fleet === 0) return stopped(p, item, "no_ships", tile);
  if (prey === undefined && shipsIn(ask.ships) === 0) {
    return stopped(p, item, "no_crew", tile);
  }
  const forecast = fleetDesk(game).read(ask);
  if (forecast === null) return item;
  if (forecast.refusal !== null) {
    return stopped(p, item, forecast.refusal, tile);
  }
  const { place, ships } = forecast;
  return {
    ...item,
    plan: { order, place, ships },
    note: tripTime(forecast.ticks) ?? undefined,
    detail:
      prey === undefined
        ? forecastText(ctx, order, forecast)
        : `${aboutOrder("sink")}\n${trip(forecast)}`,
  };
}

function titleOf(
  p: WheelParams,
  what: FleetOrder | "sink",
  tile: TileRef,
  prey?: UnitView,
): string {
  const { game } = p;
  const owner = prey?.owner() ?? game.owner(tile);
  if (what === "hold") {
    const passage = passageAt(game, tile);
    return passage === null
      ? text("fleet_hold_any")
      : text("fleet_hold_title", { passage: passageName(passage) });
  }
  return text(`fleet_${what}_title`, {
    name: owner.isPlayer() ? (owner as PlayerView).displayName() : "",
  });
}

type Snag = Parameters<typeof fleetRefusal>[1] | "no_crew";

/** That item, off: why in a word on it, in full below, and what to do. */
function stopped(
  p: WheelParams,
  item: WheelItem,
  why: Snag,
  tile: TileRef,
): WheelItem {
  const { game } = p;
  const refusal: Refusal =
    why === "no_crew"
      ? { key: "fleet_no_crew", buy: UnitType.Warship }
      : fleetRefusal(game, why, tile);
  const passage = why === "no_passage" ? nearestPassage(game, tile) : null;
  return {
    ...item,
    detail: undefined,
    snag: text(`fleet_snag.${why}`),
    ...refused(p, refusal),
    ...(passage === null
      ? {}
      : {
          fix: {
            label: text("fleet_see", { passage: passageName(passage.i) }),
            run: () => lookAt(context(p), passage.at),
          },
        }),
  };
}

// ---- At sea --------------------------------------------------------------

const PREY = [
  UnitType.Warship,
  UnitType.Submarine,
  UnitType.AircraftCarrier,
  UnitType.TransportShip,
];

/** What the click is on; the same as long as the wheel is open. */
export function seaSpot(p: WheelParams): SeaSpot {
  const { game, myPlayer: me, tile, spot } = p;
  if (spot?.sea !== undefined) return spot.sea;
  const foe = (other: PlayerView) =>
    other !== me &&
    !me.isFriendly(other) &&
    me.peaceUntil(other) <= game.ticks();
  let prey: UnitView | null = null;
  let best = p.reach * p.reach + 1;
  for (const { unit } of game.nearbyUnits(tile, p.reach, PREY)) {
    const ship = game.unit(unit.id());
    if (ship === undefined || !ship.isActive() || !foe(ship.owner())) continue;
    // Nobody is told of one under the water.
    if (ship.type() === UnitType.Submarine && !ship.targetable()) continue;
    const d = game.euclideanDistSquared(ship.tile(), tile);
    if (d >= best) continue;
    prey = ship;
    best = d;
  }
  const beach = aimedTile(context(p), "landing", tile);
  const owner = game.owner(beach);
  const near = nearestPassage(game, tile);
  const found: SeaSpot = {
    prey,
    coast: owner.isPlayer() && foe(owner as PlayerView) ? beach : null,
    strait: near !== null && near.tiles <= PASSAGE_RANGE,
  };
  if (spot !== undefined) spot.sea = found;
  return found;
}

/** Whether sinking its ships opens no war. */
function isEnemy(me: PlayerView, other: PlayerView): boolean {
  const teams = me.team() !== null && other.team() !== null;
  return teams || me.isAtWarWith(other);
}

/**
 * The orders to the fleet for a click at sea, the main one first: sink the
 * enemy ship clicked, block the passage clicked, or go there.
 */
export function seaOrders(p: WheelParams): WheelItem[] {
  const { game, myPlayer: me, tile } = p;
  const { prey, coast, strait } = seaSpot(p);
  const atWar = prey !== null && isEnemy(me, prey.owner());
  const sink = prey === null ? [] : [fleetItem(p, "hunt", prey.tile(), prey)];
  if (prey !== null && !atWar && sink[0].off === undefined) {
    // One click must not open a war by mistake: it says so, and isn't first.
    sink[0].detail = `${text("fleet_opens_war")}\n${sink[0].detail}`;
  }
  const passages = nearestPassage(game, tile) !== null;
  const hold = passages ? [fleetItem(p, "hold")] : [];
  const land =
    coast === null
      ? []
      : [fleetItem(p, "land", coast), fleetItem(p, "support", coast)];
  return [
    ...(atWar ? sink : []),
    ...(strait ? hold : []),
    fleetItem(p, "send"),
    ...(atWar ? [] : sink),
    fleetItem(p, "hunt"),
    ...(strait ? [] : hold),
    ...land,
  ];
}

const SHIPS: readonly UnitType[] = [
  UnitType.Warship,
  UnitType.Submarine,
  UnitType.AircraftCarrier,
];

/** The ships for sale, one step away: the first ring is for orders. */
export function shipyardItem(p: WheelParams): WheelItem {
  return {
    id: Ring.Ships,
    icon: drawing("warship"),
    tone: "sea",
    label: text("buy_ships"),
    title: text("buy_ships_title"),
    detail: text("buy_ships_detail"),
    ring: () =>
      buildItems(p, (type) => SHIPS.includes(type)).map((ship) => ({
        ...ship,
        stay: true,
      })),
  };
}

// ---- On land -------------------------------------------------------------

/**
 * The fleet serves the war against the country clicked. Without a ship, only
 * a war is worth the word: a port can launch one.
 */
export function supportItem(p: WheelParams, atWar = true): WheelItem[] {
  const me = p.myPlayer;
  const ready = fleetOf(me).length > 0;
  return ready || (atWar && me.units(UnitType.Port).length > 0)
    ? [fleetItem(p, "support")]
    : [];
}

/** My ships open the way to that coast, for the soldiers of the slider. */
function fleetLanding(p: WheelParams): WheelItem {
  return { ...fleetItem(p, "land"), share: undefined };
}

/**
 * Soldiers by sea to the country clicked: behind the fleet when guns wait for
 * them and I have ships to silence those, else at once in a boat.
 */
export function landItem(p: WheelParams): WheelItem {
  return landsWithFleet(p)
    ? { ...fleetLanding(p), id: "boat", label: text("boat") }
    : boatItem(p);
}

function landsWithFleet(p: WheelParams): boolean {
  const { game, spot } = p;
  if (spot?.fleetLands !== undefined) return spot.fleetLands;
  if (truceRefusal(game) !== null || fleetOf(p.myPlayer).length === 0) {
    return false;
  }
  const ask = fleetAsk(context(p), "land", p.tile);
  if (shipsIn(ask.ships) === 0) return false;
  const forecast = fleetDesk(game).read(ask);
  if (forecast === null) return false;
  const { refusal, ships, guns = 0 } = forecast;
  const lands = refusal === null && guns > 0 && shipsIn(ships) > 0;
  if (spot !== undefined) spot.fleetLands = lands;
  return lands;
}

/** The other way to land there: with the fleet, or in one boat at once. */
export function otherLanding(
  p: WheelParams,
): { id: "land_fleet" | "land_boat"; icon: string; item: WheelItem } | null {
  if (truceRefusal(p.game) !== null) return null;
  const alone = landsWithFleet(p);
  const item = alone ? boatItem(p) : fleetLanding(p);
  if (item.off !== undefined) return null;
  return alone
    ? { id: "land_boat", icon: drawing("boat"), item }
    : { id: "land_fleet", icon: item.icon, item };
}

/** A click on land in a great passage (a canal, a cape): it can be held. */
export function passageNear(
  p: WheelParams,
): { item: WheelItem; passage: string } | null {
  const near = nearestPassage(p.game, p.tile);
  if (near === null || near.tiles > PASSAGE_RANGE) return null;
  if (fleetOf(p.myPlayer).length === 0) return null;
  return { item: fleetItem(p, "hold"), passage: passageName(near.i) };
}

/**
 * Asks the engine about the orders the wheel will show for that click. What it
 * said of an earlier one may be over: nothing is settled by it.
 */
export function askAhead(click: WheelParams): Promise<void> {
  // Ships move: the one clicked is looked for at once.
  const sea = click.game.isLand(click.tile) ? undefined : seaSpot(click);
  const p = { ...click, spot: { ...newSpot(), sea } };
  const { selected: other, myPlayer: me } = p;
  if (sea !== undefined) seaOrders(p);
  else if (other !== null && other !== me && !other.isFriendly(me)) {
    supportItem(p);
    landsWithFleet(p);
  }
  return fleetDesk(p.game).settled();
}

// ---- Missions under way --------------------------------------------------

/** My missions there: near the water clicked, or against that country. */
function missionsAt(p: WheelParams): FleetMissionStatus[] {
  const { game, myPlayer: me, tile } = p;
  const missions = me.fleetMissions();
  if (missions.length === 0) return [];
  if (game.isLand(tile)) {
    const other = p.selected;
    if (other === null || other === me) return [];
    return missions.filter((m) => m.target === other.smallID());
  }
  const near = (at: TileRef, range: number) =>
    game.euclideanDistSquared(at, tile) <= range * range;
  return missions.filter(
    (m) =>
      near(m.place, MISSION_RANGE) ||
      m.ships.some((id) => {
        const ship = game.unit(id);
        return ship?.isActive() === true && near(ship.tile(), p.reach);
      }),
  );
}
/** A click this close to where a mission gathers is on it (tiles). */
const MISSION_RANGE = 30;

/** Their ships can be called back: one line per mission. */
export function missionLines(p: WheelParams): WheelItem[] {
  return missionsAt(p).map((mission) => ({
    id: `now_call_off_${mission.id}`,
    icon: drawing(FLEET_LOOKS[mission.order].icon),
    tone: "info",
    label: "",
    title: translateText("wheel_now.call_off", {
      count: mission.ships.length,
    }),
    why: missionText(p.game, mission),
    run: () => callOff(p, mission.id),
  }));
}
