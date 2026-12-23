import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  BridgeBlock,
  BuildableUnit,
  bulkCost,
  Gold,
  PlayerBuildableUnitType,
  PlayerInteraction,
  PlayerType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { renderNumber } from "@sovnation/engine-lib/Format";
import {
  AIRLIFT_RANGE,
  airliftCapacity,
  isAirBase,
  nearestAirBaseOf,
} from "@sovnation/engine-lib/game/Airlift";
import {
  ENDGAME_UNITS,
  SAM_LAND_SHARES,
  samLimit,
} from "@sovnation/engine-lib/game/Balance";
import { BRIDGE_SPAN } from "@sovnation/engine-lib/game/BridgeRules";
import { isFarmland } from "@sovnation/engine-lib/game/Climate";
import { CLOSED_NAMES } from "@sovnation/engine-lib/game/ClosedGround";
import { canLandOn } from "@sovnation/engine-lib/game/Continents";
import { EMP_LAUNCHERS, EMP_RANGE } from "@sovnation/engine-lib/game/EmpRules";
import { frontSegment } from "@sovnation/engine-lib/game/Front";
import { boatsLeft, mostBoats } from "@sovnation/engine-lib/game/Islets";
import {
  fullResourceRegions,
  hasLevels,
  isResourceType,
  resourceAreaAt,
  RESOURCES,
  type ResourceType,
} from "@sovnation/engine-lib/game/Resources";
import { shutFront } from "@sovnation/engine-lib/game/ShutFront";
import { spawnImmunityBlocksAttack } from "@sovnation/engine-lib/game/SpawnImmunity";
import { ClosedBy, skyShutFor } from "@sovnation/engine-lib/game/WorldEvents";
import {
  renderClock,
  renderDuration,
  showToast,
  type ToastAction,
  translateText,
} from "../Utils";
import type { GameView, PlayerView, UnitView } from "../view";
import { unitTypeName } from "./BuildCategories";

/**
 * SovNation: why an order was refused. Every click that does nothing says so
 * in one line (21 Dec 2026 audit: a port inland, a ship in an inlet, a
 * reloading silo and an attack during the truce were all silent).
 * `key` is under `refusal` in the language files.
 */
export interface Refusal {
  key: string;
  params?: Record<string, string | number>;
  /** Already in the player's language, instead of `key`. */
  text?: string;
  /** What would make it possible: bought or sent from the message itself. */
  buy?: PlayerBuildableUnitType;
  sendCarrier?: boolean;
}

export function refusalText(refusal: Refusal): string {
  return (
    refusal.text ??
    translateText(`refusal.${refusal.key}`, refusal.params ?? {})
  );
}

const SHIPS: readonly UnitType[] = [
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Submarine,
];
const BOMBS: readonly UnitType[] = [
  UnitType.AtomBomb,
  UnitType.HydrogenBomb,
  UnitType.MIRV,
];

/**
 * Whether anyone else plays: naming a target only asks other people for help,
 * the AI's countries never look at it.
 */
export function hasOtherPeople(game: GameView): boolean {
  const me = game.myPlayer();
  return game
    .playerViews()
    .some((p) => p !== me && p.type() === PlayerType.Human);
}

/** Seconds left of the opening truce, 0 once it is over. */
export function truceSecondsLeft(game: GameView): number {
  if (game.inSpawnPhase()) return 0;
  const left =
    game.config().spawnImmunityDuration() - game.elapsedGameSeconds() * 10;
  return Math.max(0, Math.ceil(left / 10));
}

/** The truce, while it holds: no country can be attacked yet. */
export function truceRefusal(game: GameView): Refusal | null {
  const left = truceSecondsLeft(game);
  return left > 0
    ? { key: "truce", params: { time: renderDuration(left) } }
    : null;
}

/** The peace I signed with `other`, while it holds. */
export function peaceRefusal(
  game: GameView,
  me: PlayerView,
  other: PlayerView,
): Refusal | null {
  const left = Math.ceil((me.peaceUntil(other) - game.ticks()) / 10);
  return left > 0
    ? { key: "at_peace", params: { time: renderClock(left) } }
    : null;
}

/** A `type` that opens later in the game, and when. */
export function lockedRefusal(
  game: GameView,
  me: PlayerView,
  type: UnitType,
): Refusal | null {
  if (!ENDGAME_UNITS.has(type)) return null;
  const opens = game.config().endgameOpensAtSeconds(me, type);
  if (game.elapsedGameSeconds() >= opens) return null;
  return {
    key: "locked",
    params: { unit: unitTypeName(type), time: renderClock(opens) },
  };
}

/**
 * All the SAM launchers my land gives the right to stand already: only their
 * levels can be bought. Null while there is room for one more.
 */
export function samRefusal(game: GameView, me: PlayerView): Refusal | null {
  if (game.config().isLawless(me)) return null;
  const world = game.numLandTiles();
  const limit = samLimit(me.numTilesOwned(), world);
  if (me.units(UnitType.SAMLauncher).length < limit) return null;
  const share = SAM_LAND_SHARES[limit - 1];
  return share === undefined
    ? { key: "sam_limit", params: { limit } }
    : {
        key: "sam_limit_next",
        params: { limit, next: limit + 1, percent: Math.round(share * 100) },
      };
}

/**
 * Seconds until I have `missiles` ready to fire (one by default), all my
 * silos together, or null when they don't hold that many.
 */
export function siloWait(
  game: GameView,
  me: PlayerView,
  missiles = 1,
): number | null {
  const reload = game.config().SiloCooldown();
  const waits: number[] = [];
  for (const silo of me.units(UnitType.MissileSilo)) {
    if (silo.isUnderConstruction()) continue;
    const fired = silo.missileTimerQueue();
    for (let i = 0; i < silo.level(); i++) {
      const since = fired[i];
      waits.push(
        since === undefined ? 0 : Math.max(0, since + reload - game.ticks()),
      );
    }
  }
  waits.sort((a, b) => a - b);
  const last = waits[missiles - 1];
  return last === undefined ? null : Math.ceil(last / 10);
}

/** Why a gift to a friend would not arrive, or null. */
export function giftRefusal(
  game: GameView,
  friend: PlayerView,
  may: PlayerInteraction | undefined,
  gift: "gold" | "troops",
): Refusal | null {
  if (!(gift === "gold" ? may?.canDonateGold : may?.canDonateTroops)) {
    const { donateGold, donateTroops } = game.config().gameConfig();
    // The game's settings close gifts between people only.
    const closed =
      friend.type() === PlayerType.Human &&
      !(gift === "gold" ? donateGold : donateTroops);
    const wait = closed ? 0 : (may?.donationWait ?? 0);
    return wait > 0
      ? { key: "gift_wait", params: { seconds: Math.ceil(wait / 10) } }
      : { key: "", text: translateText("radial_menu.cant_give") };
  }
  // The engine sends no more than what still fits there. Under ten is less
  // than one soldier as the player counts them.
  return gift === "troops" && game.config().roomForTroops(friend) < 10
    ? { key: "army_full" }
    : null;
}

/**
 * Why nothing leaves although I have a `type`: every one of mine is out of
 * service (an EMP missile, a strike, a capture). Null when one works.
 */
function allOff(me: PlayerView, type: UnitType): Refusal | null {
  const mine = me.units(type);
  const waits = mine.map((u) => u.secondsOff());
  if (waits.length === 0 || waits.includes(0)) return null;
  return {
    key: "building_off",
    params: {
      unit: unitTypeName(type),
      seconds: Math.min(...waits),
    },
  };
}

/** Really being built: a capture, a strike or an EMP missile stops it too. */
export function beingBuilt(unit: UnitView): boolean {
  return unit.isUnderConstruction() && !unit.isConverting();
}

/** The first of my `type` still being built, and for how long, or null. */
function builtSoon(
  game: GameView,
  me: PlayerView,
  type: UnitType,
): Refusal | null {
  const works = me.units(type).filter(beingBuilt);
  return works.length === 0 ? null : worksRefusal(game, type, works);
}

function worksRefusal(
  game: GameView,
  type: UnitType,
  works: readonly UnitView[],
): Refusal {
  const since = Math.min(...works.map((u) => u.createdAt()));
  const duration = game.config().unitInfo(type).constructionDuration ?? 0;
  const left = Math.ceil((since + duration - game.ticks()) / 10);
  return {
    key: "being_built",
    params: { unit: unitTypeName(type), seconds: Math.max(1, left) },
  };
}

/** Why no EMP missile leaves for the spot aimed at. */
function empRefusal(
  game: GameView,
  me: PlayerView,
  { emp }: BuildableUnit,
): Refusal {
  const wait = Math.max(0, Math.ceil(((emp?.until ?? 0) - game.ticks()) / 10));
  switch (emp?.block) {
    case "ally":
      return { key: "ally" };
    case "peace":
      return { key: "at_peace", params: { time: renderClock(wait) } };
    case "truce":
      return truceRefusal(game) ?? { key: "strike_protected" };
    case "off":
      return { key: "emp_off" };
    case "sheltered":
      return { key: "emp_sheltered", params: { time: renderDuration(wait) } };
    case "too_many":
      return { key: "emp_too_many" };
    case "too_far":
      return me.units(...EMP_LAUNCHERS).length === 0
        ? { key: "emp_no_launcher" }
        : { key: "emp_too_far", params: { range: EMP_RANGE } };
    case "reloading":
      return { key: "emp_reloading", params: { seconds: wait } };
    default:
      return { key: "emp_no_target" };
  }
}

/** Why no military bridge can be thrown near the spot aimed at. */
function bridgeRefusal(
  game: GameView,
  me: PlayerView,
  block: BridgeBlock,
  tile: TileRef,
): Refusal {
  switch (block) {
    case "ally":
      return { key: "ally" };
    case "carrier":
      return (
        continentRefusal(game, me, tile) ??
        (me.units(UnitType.AircraftCarrier).length > 0
          ? { key: "needs_carrier" }
          : { key: "needs_carrier_none", buy: UnitType.AircraftCarrier })
      );
    case "too_wide":
      return { key: "bridge_too_wide", params: { range: BRIDGE_SPAN } };
    case "crowded":
      return { key: "too_close" };
    default:
      return { key: `bridge_${block}` };
  }
}

/** A site moves this far from the click to find room (the engine's rule). */
const SITE_REACH = 15;

/**
 * Why my land around `tile` holds no site of `type`, or null when it can hold
 * one, whatever it costs: no such resource, only inland, a region that has
 * all its sites (everyone's count), or no room between the buildings.
 */
export function siteRefusal(
  game: GameView,
  me: PlayerView,
  type: ResourceType,
  tile: TileRef,
): Refusal | null {
  const none: Refusal = { key: "resource_region" };
  if (!game.config().resourceRegions()) return none;
  const map = game as unknown as GameMap;
  const full = fullResourceRegions(map, type, game.units(type), true);
  const buildings = game.nearbyUnits(
    tile,
    SITE_REACH * 2,
    Structures.types,
    undefined,
    true,
  );
  const room = game.config().structureMinDist() ** 2;
  const mine = me.smallID();
  const x0 = game.x(tile);
  const y0 = game.y(tile);
  let inland = false;
  let capped = false;
  let crowded = false;
  for (let dy = -SITE_REACH; dy <= SITE_REACH; dy++) {
    for (let dx = -SITE_REACH; dx <= SITE_REACH; dx++) {
      if (dx * dx + dy * dy >= SITE_REACH * SITE_REACH) continue;
      if (!game.isValidCoord(x0 + dx, y0 + dy)) continue;
      const t = game.ref(x0 + dx, y0 + dy);
      if (game.ownerID(t) !== mine) continue;
      const region = resourceAreaAt(map, type, t);
      if (region < 0) continue;
      if (RESOURCES[type].coastal && !game.isShore(t)) inland = true;
      else if (full.has(region)) capped = true;
      else if (
        buildings.some(
          ({ unit }) => game.euclideanDistSquared(unit.tile(), t) < room,
        )
      ) {
        crowded = true;
      } else return null;
    }
  }
  if (crowded) return { key: "too_close" };
  if (capped) return { key: "resource_full" };
  return inland ? { key: "needs_coast" } : none;
}

/** Why `unit` can't be built or fired at `tile`. */
export function buildRefusal(
  game: GameView,
  me: PlayerView,
  unit: BuildableUnit,
  tile: TileRef,
  amount = 1,
): Refusal {
  const type = unit.type;
  // Its own reason first: more gold would not help.
  const locked = lockedRefusal(game, me, type);
  if (locked !== null) return locked;
  if (type === UnitType.SAMLauncher) {
    const full = samRefusal(game, me);
    if (full !== null) return full;
  }
  if (type === UnitType.EmpMissile && unit.emp?.block !== null) {
    return truceRefusal(game) ?? empRefusal(game, me, unit);
  }
  const noBridge = unit.bridge?.block ?? null;
  if (noBridge !== null) return bridgeRefusal(game, me, noBridge, tile);
  if (BOMBS.includes(type)) {
    const waiting = truceRefusal(game);
    if (waiting !== null) return waiting;
    const wait = siloWait(game, me);
    if (wait === null) {
      return (
        allOff(me, UnitType.MissileSilo) ??
        builtSoon(game, me, UnitType.MissileSilo) ?? { key: "no_silo" }
      );
    }
    if (wait > 0) return { key: "silo_reload", params: { seconds: wait } };
  }
  const price = bulkCost(unit, amount);
  if (me.gold() < price) {
    return {
      key: "gold",
      params: { missing: renderNumber(price - me.gold()) },
    };
  }
  if (BOMBS.includes(type)) {
    if (game.owner(tile) === me) return { key: "own_land_bomb" };
    const owner = game.owner(tile);
    if (!owner.isPlayer()) {
      return { key: type === UnitType.MIRV ? "mirv_target" : "bomb_target" };
    }
    return (
      peaceRefusal(game, me, owner as PlayerView) ?? { key: "bomb_target" }
    );
  }
  if (type === UnitType.Bomber) {
    return me
      .units(UnitType.Airport, UnitType.AircraftCarrier)
      .some((base) => isAirBase(base))
      ? { key: "bomber_full" }
      : (builtSoon(game, me, UnitType.Airport) ?? {
          key: "bomber_no_base",
          buy: UnitType.Airport,
        });
  }
  if (SHIPS.includes(type)) {
    if (!me.units(UnitType.Port).some((p) => !p.isUnderConstruction())) {
      return (
        allOff(me, UnitType.Port) ??
        builtSoon(game, me, UnitType.Port) ?? { key: "no_port" }
      );
    }
    if (game.isLand(tile)) return { key: "ship_on_land" };
    if (game.isSolidIce(tile)) return { key: "sea_frozen" };
    if (game.isDryRiver(tile)) return { key: "river_dry" };
    return {
      key: me.units(UnitType.Port).every((p) => iceAround(game, p.tile(), 2))
        ? "port_icebound"
        : "ship_far",
    };
  }
  if (game.isLand(tile) && game.owner(tile) !== me) {
    return { key: "not_yours" };
  }
  if (type === UnitType.Port || type === UnitType.CoastalBattery) {
    return { key: "needs_coast" };
  }
  if (!game.isLand(tile)) return { key: "not_yours" };
  // (A post is dug anywhere: PlayerImpl.driestOf.)
  if (type !== UnitType.DefensePost) {
    const closed = game.closedGround(tile);
    if (closed === ClosedBy.Flood) return { key: "under_water" };
    if (closed === ClosedBy.Fire) return { key: "on_fire" };
  }
  if (isResourceType(type)) {
    return siteRefusal(game, me, type, tile) ?? { key: "resource_region" };
  }
  if (
    type === UnitType.Farm &&
    !isFarmland(game, tile, game.config().polarClimate())
  ) {
    return { key: "farm_plain" };
  }
  return { key: "too_close" };
}

/** Why `building` of mine can't gain a level at `price`, or null. */
export function upgradeRefusal(
  game: GameView,
  me: PlayerView,
  building: UnitView,
  price: Gold,
): Refusal | null {
  const type = building.type();
  const unit = unitTypeName(type);
  if (!hasLevels(type)) return { key: "no_levels", params: { unit } };
  if (beingBuilt(building)) return worksRefusal(game, type, [building]);
  if (building.isUnderConstruction()) {
    return {
      key: "building_off",
      params: { unit, seconds: building.secondsOff() },
    };
  }
  const locked = lockedRefusal(game, me, type);
  if (locked !== null || me.gold() >= price) return locked;
  return {
    key: "gold",
    params: { missing: renderNumber(price - me.gold()) },
  };
}

/**
 * Across an ocean, out of my carriers' reach: no boat or plane lands there
 * (the engine's rule, Continents.ts).
 */
export function continentRefusal(
  game: GameView,
  me: PlayerView,
  tile: TileRef,
): Refusal | null {
  if (canLandOn(game, me, tile)) return null;
  return me.units(UnitType.AircraftCarrier).length > 0
    ? { key: "needs_carrier", sendCarrier: true }
    : { key: "needs_carrier_none", buy: UnitType.AircraftCarrier };
}

/** Whether all the water within `reach` tiles of `tile` is under ice. */
export function iceAround(
  game: GameView,
  tile: TileRef,
  reach: number,
): boolean {
  const x0 = game.x(tile);
  const y0 = game.y(tile);
  let ice = false;
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      if (!game.isValidCoord(x0 + dx, y0 + dy)) continue;
      const t = game.ref(x0 + dx, y0 + dy);
      if (!game.isWater(t)) continue;
      if (!game.isSolidIce(t)) return false;
      ice = true;
    }
  }
  return ice;
}

/** A coast this close to `tile` is the one a boat would land on (tiles). */
const BEACH_REACH = 12;

/** SovNation: the ice off that coast keeps boats away. */
export function iceRefusal(game: GameView, tile: TileRef): Refusal | null {
  return iceAround(game, tile, BEACH_REACH) ? { key: "coast_frozen" } : null;
}

/**
 * Every boat I may send to `tile` is at sea already: the next one waits for
 * it. Small islands have boats of their own (see Islets).
 */
export function boatsOutRefusal(
  game: GameView,
  me: PlayerView,
  tile: TileRef,
): Refusal | null {
  if (boatsLeft(game, me, tile) > 0) return null;
  return {
    key: "boats_out",
    text: translateText("events_display.no_boats_available", {
      max: mostBoats(game, tile),
    }),
  };
}

/** Why a click on `tile` sends no attack, or null when there's nothing to say. */
export function attackRefusal(
  game: GameView,
  me: PlayerView,
  tile: TileRef,
): Refusal | null {
  if (!game.isLand(tile)) return null;
  if (game.isImpassable(tile)) return { key: "impassable" };
  const owner = game.owner(tile);
  if (owner === me) return null;
  if (owner.isPlayer()) {
    if (me.isFriendly(owner as PlayerView)) return { key: "ally" };
    const waiting =
      peaceRefusal(game, me, owner as PlayerView) ?? truceRefusal(game);
    if (waiting !== null) return waiting;
  }
  if (me.troops() < 10) return { key: "no_troops" };
  return (
    continentRefusal(game, me, tile) ??
    iceRefusal(game, tile) ?? { key: "out_of_reach" }
  );
}

/**
 * The flood, the fire or the sandstorm that closes all of my border a press
 * at `tile` attacks over, or null when some of it is open.
 */
export function closedFront(
  game: GameView,
  me: PlayerView,
  tile: TileRef,
): (typeof CLOSED_NAMES)[ClosedBy] | null {
  if (!mayClose(game)) return null;
  const map = game as unknown as GameMap;
  const target = game.ownerID(tile);
  const front = frontSegment(map, me.smallID(), target, tile, target === 0);
  const shut = shutFront(
    map,
    (t) => game.closedGround(t) !== null,
    front,
    target,
  );
  return shut === null ? null : CLOSED_NAMES[game.closedGround(shut)!];
}

/** Whether anything may close some ground now, before any is looked at. */
export function mayClose(game: GameView): boolean {
  return (
    game.worldEvents.all().length > 0 ||
    (game
      .config()
      .seasonAt(game.ticks())
      ?.flood.some((rank) => rank > 0) ??
      false)
  );
}

/** The same as a refusal. */
export function closedRefusal(
  game: GameView,
  me: PlayerView,
  tile: TileRef,
): Refusal | null {
  const by = closedFront(game, me, tile);
  return by === null ? null : { key: `closed_${by}` };
}

/**
 * Why no plane of mine reaches `tile`: too far, or the carrier that is close
 * enough is being repaired (saying "too far" next to it reads like a bug).
 */
export function airliftFar(
  game: GameView,
  me: PlayerView,
  tile: TileRef,
): Refusal {
  const repaired = me
    .units(UnitType.AircraftCarrier)
    .some(
      (c) =>
        !isAirBase(c) &&
        !c.isUnderConstruction() &&
        game.euclideanDistSquared(c.tile(), tile) <= AIRLIFT_RANGE ** 2,
    );
  return repaired
    ? { key: "airlift_carrier_repair" }
    : { key: "airlift_far", params: { range: AIRLIFT_RANGE } };
}

/**
 * Seconds before my fleet and my planes have oil again, or null when they do:
 * an embargo, and no well at work. The engine says so itself (`progress`).
 */
export function noFuel(game: GameView, me: PlayerView): number | null {
  const embargo = me.influenceOf?.("embargo") ?? null;
  if (embargo === null || embargo.progress <= 0) return null;
  return Math.max(1, Math.ceil((embargo.until - game.ticks()) / 10));
}

/** Whether planes fly at `tile` in this weather. */
export function skyOpen(game: GameView, tile: TileRef): boolean {
  return skyShutFor(game, game.worldEvents.all(), tile, game.ticks()) === 0;
}

/** Why the weather keeps planes from `tile`, or from leaving any of `bases`
 *  for it: those that would, if they could. */
export function skyRefusal(
  game: GameView,
  tile: TileRef,
  bases: readonly UnitView[],
): Refusal | null {
  const seconds = (at: TileRef) =>
    Math.ceil(skyShutFor(game, game.worldEvents.all(), at, game.ticks()) / 10);
  const there = seconds(tile);
  if (there > 0) return { key: "sky_shut_there", params: { seconds: there } };
  if (bases.length === 0) return null;
  const first = Math.min(...bases.map((b) => seconds(b.tile())));
  return first > 0
    ? { key: "sky_shut_base", params: { seconds: first } }
    : null;
}

/** An airlift about to leave, or why none can. */
export type AirliftPlan = { troops: number; full: boolean } | Refusal;

/**
 * The airlift a click on the land at `tile` sends with `troops` of mine: how
 * many the plane really carries (`full`: fewer than asked), or why none
 * leaves. The engine decides by the same rules (AirliftExecution.ts).
 */
export function planAirlift(
  game: GameView,
  me: PlayerView,
  tile: TileRef,
  troops: number,
): AirliftPlan {
  if (game.isImpassable(tile)) return { key: "impassable" };
  const owner = game.owner(tile);
  if (owner.isPlayer() && owner !== me) {
    const other = owner as PlayerView;
    if (me.isFriendly(other)) return { key: "ally" };
    const peace = peaceRefusal(game, me, other);
    if (peace !== null) return peace;
    if (spawnImmunityBlocksAttack(me, other, game)) {
      return truceRefusal(game) ?? { key: "airlift_far" };
    }
  }
  const dry = noFuel(game, me);
  if (dry !== null) return { key: "no_fuel", params: { seconds: dry } };
  const bases = me.units(UnitType.Airport, UnitType.AircraftCarrier);
  const base =
    nearestAirBaseOf(
      game,
      bases.filter((b) => skyOpen(game, b.tile())),
      tile,
    ) ?? nearestAirBaseOf(game, bases, tile);
  if (base === null) {
    const far = airliftFar(game, me, tile);
    return far.key === "airlift_far" && !bases.some(isAirBase)
      ? { key: "airlift_no_base", buy: UnitType.Airport }
      : far;
  }
  if (owner !== me) {
    const sea = continentRefusal(game, me, tile);
    if (sea !== null) return sea;
  }
  const sky = skyRefusal(game, tile, [base]);
  if (sky !== null) return sky;
  // Fewer than one troop as the player counts them.
  if (Math.min(troops, me.troops()) < 10) return { key: "no_troops" };
  const cap = airliftCapacity(base);
  return { troops: Math.min(troops, cap), full: troops > cap };
}

/**
 * Shows the refusal for a moment, under the top row, with the button that
 * puts it right when there is one.
 */
export function showRefusal(
  refusal: Refusal | null,
  action?: ToastAction | null,
): void {
  if (refusal === null) return;
  // With a button to reach, it stays long enough to be clicked.
  const shown = action ? 6000 : 2600;
  showToast(refusalText(refusal), "red", shown, action ?? undefined);
}
