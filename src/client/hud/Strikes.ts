import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  BuildableUnit,
  bulkCost,
  Gold,
  maxBulkAmount,
  PlayerBuildableUnitType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { renderNumber, renderTroops } from "@sovnation/engine-lib/Format";
import {
  airliftCapacity,
  isAirBase,
  isCarrierInService,
} from "@sovnation/engine-lib/game/Airlift";
import {
  CARRIER_AIR_ZONE,
  ENDGAME_UNITS,
  SUBMARINE_RELOAD_SECONDS,
} from "@sovnation/engine-lib/game/Balance";
import {
  boatsLeft,
  boatsLeftForMainland,
} from "@sovnation/engine-lib/game/Islets";
import { spawnImmunityBlocksAttack } from "@sovnation/engine-lib/game/SpawnImmunity";
import {
  ASSAULT_PLANES,
  assaultBases,
  BOMB_SPREAD,
  BOMBER_RANGE,
  BOMBER_REARM_SECONDS,
  BOMBER_SPEED,
  COAST_DEPTH,
  hangarSize,
  isCoastal,
  LANDING_BOATS,
  readyBombers,
  readySubmarines,
  SALVO_MISSILES,
  SALVO_NOTICE_TICKS,
  SALVO_PRICE,
  SALVO_RANGE,
  SALVO_SPREAD,
  shelterLeft,
} from "@sovnation/engine-lib/game/StrikeRules";
import {
  computeNukeControlPoints,
  computeTrajectoryThresholds,
} from "../render/gl/utils/NukeTrajectory";
import {
  DEFAULT_STRIKE_OPTIONS,
  ENOUGH_BOMBS,
  StrikeKind,
  StrikeOptions,
  UIState,
} from "../UIState";
import { renderClock, translateText } from "../Utils";
import type { GameView, PlayerView, UnitView } from "../view";
import { breaksAlliance, ownLandInBlast } from "./Blast";
import {
  airliftFar,
  continentRefusal,
  noFuel,
  peaceRefusal,
  planAirlift,
  Refusal,
  siloWait,
  skyOpen,
  skyRefusal,
  truceRefusal,
} from "./Refusal";

/**
 * SovNation: the orders of the Operations board, as the screen explains them:
 * whether each can be given now, what it costs or waits for, and, over a spot
 * of the map, what a click there would do or why it would do nothing. The
 * engine decides by the same rules (engine-lib/game/StrikeRules.ts).
 */
export type BoardOrder = StrikeKind | "airlift" | "fleet" | "defend";

/** A line of text: `key` in the language files, and its numbers. */
export interface Line {
  key: string;
  params?: Record<string, string | number>;
}

export interface OrderStatus {
  state: "ready" | "wait" | "poor" | "locked";
  /** Under `strikes.status`. */
  note: Line;
  /** What it costs, given now. */
  price: Gold;
  /** What to buy to be able to give it. */
  buy?: PlayerBuildableUnitType;
}

/** `line` in the player's language; units are named by their own key. */
export function lineText(section: string, line: Line): string {
  const params = { ...line.params };
  if (typeof params.unit === "string") {
    params.unit = translateText(params.unit);
  }
  return translateText(`${section}.${line.key}`, params);
}

/** Fewest bombs worth calling a saturation, and most the engine sends. */
export const MIN_BOMBS = 2;
export const MAX_BOMBS = 8;
/** Fewer troops than this is nobody as the player counts them. */
const ONE_TROOP = 10;

const NAMES: Partial<Record<UnitType, string>> = {
  [UnitType.Submarine]: "submarine",
  [UnitType.Bomber]: "bomber",
  [UnitType.AircraftCarrier]: "aircraft_carrier",
  [UnitType.Airport]: "airport",
  [UnitType.Port]: "port",
  [UnitType.MissileSilo]: "missile_silo",
  [UnitType.Warship]: "warship",
};
/** `unit_type` key of a unit an order needs. */
export function unitNameKey(type: UnitType): string {
  return `unit_type.${NAMES[type]}`;
}

const AT_SEA: readonly UnitType[] = [
  UnitType.Submarine,
  UnitType.AircraftCarrier,
  UnitType.Warship,
];

function built(units: UnitView[]): UnitView[] {
  return units.filter((u) => u.isActive() && !u.isUnderConstruction());
}

/** I own what an order needs, but none of it works yet: what to wait for. */
function notInService(
  units: readonly UnitView[],
  type: UnitType,
): OrderStatus | null {
  const mine = units.filter((u) => u.isActive());
  if (mine.length === 0) return null;
  const unit = unitNameKey(type);
  const off = mine.map((u) => u.secondsOff()).filter((s) => s > 0);
  return off.length === 0
    ? wait("building", { unit })
    : wait("off", { unit, seconds: Math.min(...off) });
}

/** Something is missing: what to buy, or when it can be bought. */
function missing(
  game: GameView,
  me: PlayerView,
  type: PlayerBuildableUnitType,
): OrderStatus {
  // A ship takes a port, a bomber a base: that comes first.
  let need = type;
  if (AT_SEA.includes(type) && built(me.units(UnitType.Port)).length === 0) {
    need = UnitType.Port;
  } else if (type === UnitType.Bomber && airBases(me).length === 0) {
    need = UnitType.Airport;
  }
  const waiting = notInService(me.units(need), need);
  if (waiting !== null) return waiting;
  const opens = ENDGAME_UNITS.has(need)
    ? game.config().endgameOpensAtSeconds(me, need)
    : 0;
  if (game.elapsedGameSeconds() < opens) {
    return {
      state: "locked",
      note: {
        key: "opens",
        params: { unit: unitNameKey(need), time: renderClock(opens) },
      },
      price: 0n,
    };
  }
  return {
    state: "locked",
    note: { key: "needs", params: { unit: unitNameKey(need) } },
    price: 0n,
    ...(game.config().isUnitDisabled(need) ? {} : { buy: need }),
  };
}

export function airBases(me: PlayerView): UnitView[] {
  return me
    .units(UnitType.Airport, UnitType.AircraftCarrier)
    .filter((u) => isAirBase(u));
}

/** Places left for bombers in `bases`, all of my air bases. */
export function freeHangars(
  me: PlayerView,
  bases: readonly UnitView[],
): number {
  if (bases.length === 0) return 0;
  const places = bases.reduce((sum, b) => sum + hangarSize(b), 0);
  return Math.max(0, places - me.units(UnitType.Bomber).length);
}

function carriersInService(me: PlayerView): UnitView[] {
  return me
    .units(UnitType.AircraftCarrier)
    .filter((u) => isCarrierInService(u));
}

export function bomberBase(
  game: GameView,
  bomber: UnitView,
): UnitView | undefined {
  const id = bomber.targetUnitId();
  return id === undefined ? undefined : game.unit(id);
}

/** Seconds before the first of `units` has reloaded. */
function reloadWait(
  game: GameView,
  units: readonly UnitView[],
  seconds: number,
): number {
  let best = seconds * 10;
  for (const u of units) {
    const since = u.missileTimerQueue()[0];
    if (since === undefined) continue;
    best = Math.min(best, since + seconds * 10 - game.ticks());
  }
  return Math.max(1, Math.ceil(best / 10));
}

function loadedSilos(me: PlayerView): UnitView[] {
  return built(me.units(UnitType.MissileSilo));
}

/** What one submarine's salvo costs me (EngineConfig.salvoPrice). */
export function salvoPrice(game: GameView, me: PlayerView): Gold {
  const { infiniteGold, hostCheats } = game.config().gameConfig();
  const free =
    infiniteGold || (hostCheats?.infiniteGold === true && me.isLobbyCreator());
  return free ? 0n : BigInt(SALVO_PRICE);
}

/** Bombs a saturation would fire now: asked for, loaded and paid for. */
export function bombsReady(
  me: PlayerView,
  wanted: number,
  bomb: BuildableUnit | null,
): number {
  const afford = bomb === null ? MAX_BOMBS : maxBulkAmount(bomb, me.gold());
  return Math.min(
    Math.max(MIN_BOMBS, wanted),
    MAX_BOMBS,
    me.readyMissileCount(),
    afford,
  );
}

/** Bombs of a saturation, and how many the launchers on their way can shoot down. */
export interface BombCount {
  sent: number;
  stopped: number;
}

/**
 * What a saturation of `tile` sends now: as many bombs as asked, or as it
 * takes. A launcher shoots down one bomb per level, then reloads. Everybody's
 * count but mine and my friends': they all fire at what comes within reach,
 * over the spot or on the way there.
 */
export function bombsAt(
  game: GameView,
  me: PlayerView,
  ui: UIState,
  tile: TileRef,
): BombCount {
  // As SaturationExecution takes them: the nearest silos first.
  const silos = loadedSilos(me)
    .map((s) => ({
      tile: s.tile(),
      bombs: s.level() - s.missileTimerQueue().length,
    }))
    .filter((s) => s.bombs > 0)
    .sort(
      (a, b) =>
        game.manhattanDist(a.tile, tile) - game.manhattanDist(b.tile, tile),
    );
  const x = game.x(tile);
  const y = game.y(tile);
  const waiting = game.units(UnitType.SAMLauncher).filter((sam) => {
    const owner = sam.owner();
    if (sam.isUnderConstruction() || owner === me) return false;
    return !me.isFriendly(owner) && me.peaceUntil(owner) <= game.ticks();
  });
  const reach = (sam: UnitView, from: TileRef): boolean => {
    const r = game.config().samRange(sam.level());
    if (game.euclideanDistSquared(sam.tile(), tile) <= r * r) return true;
    const x0 = game.x(from);
    const y0 = game.y(from);
    const curve = computeNukeControlPoints(x0, y0, x, y, game.height(), true);
    const it = { x: game.x(sam.tile()), y: game.y(sam.tile()), r };
    const flight = computeTrajectoryThresholds(curve, x0, y0, x, y, [it]);
    return flight.tSamIntercept < 1;
  };

  const { bombs } = ui.strikeOptions ?? DEFAULT_STRIKE_OPTIONS;
  const enough = bombs === ENOUGH_BOMBS;
  const most = bombsReady(me, enough ? MAX_BOMBS : bombs, ui.bombPrice ?? null);
  let sent = 0;
  let stopped = 0;
  for (const silo of silos) {
    if (sent >= most) break;
    // This silo's bombs meet launchers that the others' did not.
    for (let i = waiting.length - 1; i >= 0; i--) {
      if (!reach(waiting[i], silo.tile)) continue;
      stopped += waiting[i].level();
      waiting.splice(i, 1);
    }
    sent = Math.min(most, sent + silo.bombs);
    if (enough && sent > stopped) {
      sent = Math.min(sent, Math.max(MIN_BOMBS, stopped + 1));
      if (sent >= MIN_BOMBS) break;
    }
  }
  return { sent, stopped };
}

/** The boats left for a landing: at `beach`, or before it is chosen. */
function freeBoats(game: GameView, me: PlayerView, beach?: TileRef): number {
  if (game.config().isUnitDisabled(UnitType.TransportShip)) return 0;
  return beach === undefined
    ? boatsLeftForMainland(game, me)
    : boatsLeft(game, me, beach);
}

/** By game, when my airborne assault under way drops its soldiers. */
const assaults = new WeakMap<GameView, number>();

/** Remembers the assault the engine says has left: there is one at a time. */
export function watchAssault(game: GameView, me: PlayerView): void {
  const told = game.updatesSinceLastTick()?.[GameUpdateType.DisplayEvent];
  for (const { message, playerID, params } of told ?? []) {
    if (message !== "events_display.assault_away") continue;
    if (playerID !== me.smallID()) continue;
    assaults.set(game, game.ticks() + 10 * Number(params?.seconds ?? 0));
  }
}

const ready = (
  key: string,
  params: Line["params"],
  price = 0n,
): OrderStatus => ({
  state: "ready",
  note: { key, params },
  price,
});
const wait = (key: string, params?: Line["params"]): OrderStatus => ({
  state: "wait",
  note: { key, params },
  price: 0n,
});

/** Whether `order` can be given now, wherever it goes. */
export function orderStatus(
  game: GameView,
  me: PlayerView,
  order: BoardOrder,
  /** The price of atom bombs, once known. */
  bomb: BuildableUnit | null = null,
): OrderStatus {
  switch (order) {
    case "salvo": {
      const subs = built(me.units(UnitType.Submarine));
      if (subs.length === 0) return missing(game, me, UnitType.Submarine);
      const loaded = subs.filter((s) => !s.isInCooldown()).length;
      if (loaded === 0) {
        return wait("reload", {
          seconds: reloadWait(game, subs, SUBMARINE_RELOAD_SECONDS),
        });
      }
      const price = salvoPrice(game, me);
      if (me.gold() < price) return poor(price - me.gold(), price);
      return ready("salvo", { count: loaded }, price * BigInt(loaded));
    }
    case "bombers": {
      const wing = built(me.units(UnitType.Bomber));
      if (wing.length === 0) return missing(game, me, UnitType.Bomber);
      const dry = noFuel(game, me);
      if (dry !== null) return wait("no_fuel", { seconds: dry });
      const home = wing.filter((b) => b.targetTile() === undefined);
      const loaded = home.filter((b) => {
        const base = bomberBase(game, b);
        return !b.isInCooldown() && base !== undefined && isAirBase(base);
      });
      if (loaded.length > 0) return ready("bombers", { count: loaded.length });
      // The rearming starts once they have landed: in the air, no time to give.
      const rearming = home.filter(
        (b) => b.isInCooldown() && b.tile() === bomberBase(game, b)?.tile(),
      );
      if (rearming.length === 0) {
        if (home.every((b) => b.isInCooldown())) return wait("flying");
        // Loaded, on a base that lets nothing take off.
        const parked = home.find((b) => !b.isInCooldown())!;
        const base = bomberBase(game, parked);
        if (base?.type() === UnitType.AircraftCarrier) return wait("repair");
        return (
          notInService(base ? [base] : [], UnitType.Airport) ?? wait("flying")
        );
      }
      return wait("reload", {
        seconds: reloadWait(game, rearming, BOMBER_REARM_SECONDS),
      });
    }
    case "saturation": {
      if (loadedSilos(me).length === 0) {
        return missing(game, me, UnitType.MissileSilo);
      }
      const loaded = me.readyMissileCount();
      if (loaded < MIN_BOMBS) {
        const levels = loadedSilos(me).reduce((sum, s) => sum + s.level(), 0);
        if (levels < MIN_BOMBS) {
          return {
            state: "locked",
            note: { key: "two_missiles" },
            price: 0n,
            buy: UnitType.MissileSilo,
          };
        }
        return wait("reload", {
          seconds: Math.max(1, siloWait(game, me, MIN_BOMBS) ?? 1),
        });
      }
      if (bomb !== null && maxBulkAmount(bomb, me.gold()) < MIN_BOMBS) {
        const price = bulkCost(bomb, MIN_BOMBS);
        return poor(price - me.gold(), price);
      }
      return ready("missiles", { count: loaded });
    }
    case "landing": {
      if (me.units(UnitType.AircraftCarrier).length === 0) {
        return missing(game, me, UnitType.AircraftCarrier);
      }
      const now = me.landing();
      if (now !== null && now.phase !== "hold") return wait("under_way");
      const dry = noFuel(game, me);
      if (dry !== null) return wait("no_fuel", { seconds: dry });
      const carriers = carriersInService(me);
      if (carriers.length === 0) return wait("repair");
      if (freeBoats(game, me) < 1) return wait("boats");
      if (me.troops() < ONE_TROOP) return wait("no_troops");
      return ready("carriers", { count: carriers.length });
    }
    case "assault":
    case "airlift": {
      const bases = airBases(me);
      if (bases.length === 0) {
        return me.units(UnitType.AircraftCarrier).length > 0
          ? wait("repair")
          : missing(game, me, UnitType.Airport);
      }
      const dry = noFuel(game, me);
      if (dry !== null) return wait("no_fuel", { seconds: dry });
      if (me.troops() < ONE_TROOP) return wait("no_troops");
      const room = bases.map((b) => airliftCapacity(b)).sort((a, b) => b - a);
      if (order === "airlift") {
        return ready("airlift", { troops: renderTroops(room[0]) });
      }
      if ((assaults.get(game) ?? 0) > game.ticks()) return wait("under_way");
      const planes = room.slice(0, ASSAULT_PLANES);
      return ready("assault", {
        count: planes.length,
        troops: renderTroops(planes.reduce((a, b) => a + b, 0)),
      });
    }
    case "fleet": {
      const ships = me.units(
        UnitType.Warship,
        UnitType.AircraftCarrier,
        UnitType.Submarine,
      ).length;
      if (ships === 0) return missing(game, me, UnitType.Warship);
      return ready("ships", { count: ships });
    }
    case "defend": {
      if (me.troops() < ONE_TROOP) return wait("no_troops");
      return ready("defend", {
        ships: me.units(UnitType.Warship).length,
        troops: renderTroops(defenceTroops(me)),
      });
    }
  }
}

function poor(short: Gold, price: Gold): OrderStatus {
  return {
    state: "poor",
    note: { key: "gold", params: { missing: renderNumber(short) } },
    price,
  };
}

/** What a click on a spot would do, or why it would do nothing. */
export type AimReading =
  | { refusal: Refusal }
  | {
      refusal: null;
      /** Under `strikes.aim`. */
      title: Line;
      detail: Line | null;
      /** Something asked for that will not come, or will hit nothing. */
      warning?: Line | null;
      /** Where it happens, when that isn't where the pointer is. */
      at?: TileRef | null;
    };

/** Why no attack can be aimed at `tile` at all, or null. */
export function targetRefusal(
  game: GameView,
  me: PlayerView,
  tile: TileRef,
): Refusal | null {
  if (!game.isLand(tile)) return { key: "strike_on_sea" };
  if (game.isImpassable(tile)) return { key: "impassable" };
  const owner = game.owner(tile);
  if (owner === me) return { key: "own_land_strike" };
  if (!owner.isPlayer()) return { key: "strike_nobody" };
  const other = owner as PlayerView;
  if (me.isFriendly(other)) return { key: "ally" };
  const peace = peaceRefusal(game, me, other);
  if (peace !== null) return peace;
  if (spawnImmunityBlocksAttack(me, other, game)) {
    return truceRefusal(game) ?? { key: "strike_protected" };
  }
  return null;
}

/** The bombers that would leave for `tile`, or why none does. */
function wingFor(
  game: GameView,
  me: PlayerView,
  tile: TileRef,
): UnitView[] | Refusal {
  const loaded = readyBombers(game, me.units(UnitType.Bomber), tile, (b) =>
    bomberBase(game, b),
  );
  if (loaded.length === 0) {
    return { key: "bombers_far", params: { range: BOMBER_RANGE } };
  }
  return (
    skyRefusal(game, tile, loaded) ??
    loaded.filter((b) => skyOpen(game, b.tile()))
  );
}

/** The ice of a frozen sea, opened by a salvo or by bombers. */
function aimAtIce(
  game: GameView,
  me: PlayerView,
  kind: StrikeKind,
  tile: TileRef,
): AimReading | null {
  if (game.isLand(tile)) return null;
  if (kind !== "salvo" && kind !== "bombers") return null;
  if (!game.isSolidIce(tile)) {
    return { refusal: { key: "strike_open_sea" } };
  }
  const detail = { key: "ice_detail" };
  if (kind === "bombers") {
    const wing = wingFor(game, me, tile);
    if ("key" in wing) return { refusal: wing };
    return {
      refusal: null,
      title: { key: "ice_bombers", params: { count: wing.length } },
      detail,
    };
  }
  const subs = readySubmarines(game, me.units(UnitType.Submarine), tile);
  if (subs.length === 0) {
    return { refusal: { key: "salvo_far", params: { range: SALVO_RANGE } } };
  }
  const paid = Math.min(subs.length, Number(me.gold() / BigInt(SALVO_PRICE)));
  return {
    refusal: null,
    title: { key: "ice_salvo", params: { count: paid * SALVO_MISSILES } },
    detail,
  };
}

/** The troops an attack takes: the share the slider says. */
export function shareOfTroops(me: PlayerView, ui: UIState): number {
  return Math.floor(me.troops() * ui.attackRatio);
}

/** Reads `tile` for the attack that is armed. */
export function aimStrike(
  game: GameView,
  me: PlayerView,
  kind: StrikeKind,
  tile: TileRef,
  ui: UIState,
): AimReading {
  const no = (key: string, params?: Refusal["params"]): AimReading => ({
    refusal: { key, params },
  });
  const bomb = ui.bombPrice ?? null;
  const status = orderStatus(game, me, kind, bomb);
  if (status.state !== "ready") return { refusal: statusRefusal(status) };
  const ice = aimAtIce(game, me, kind, tile);
  if (ice !== null) return ice;
  const bad = targetRefusal(game, me, tile);
  if (bad !== null) return { refusal: bad };
  const name = (game.owner(tile) as PlayerView).displayName();
  switch (kind) {
    case "salvo": {
      if (!isCoastal(game, tile))
        return no("salvo_inland", { depth: COAST_DEPTH });
      const subs = readySubmarines(game, me.units(UnitType.Submarine), tile);
      if (subs.length === 0) return no("salvo_far", { range: SALVO_RANGE });
      const price = salvoPrice(game, me);
      const paid =
        price === 0n
          ? subs.length
          : Math.min(subs.length, Number(me.gold() / price));
      return {
        refusal: null,
        title: {
          key: "salvo",
          params: { count: paid * SALVO_MISSILES, name },
        },
        detail: {
          key: "salvo_detail",
          params: {
            gold: renderNumber(price * BigInt(paid)),
            seconds: SALVO_NOTICE_TICKS / 10,
          },
        },
        warning: hitWarning(game, tile, SALVO_SPREAD, true),
      };
    }
    case "bombers": {
      const sea = continentRefusal(game, me, tile);
      if (sea !== null) return { refusal: sea };
      const wing = wingFor(game, me, tile);
      if ("key" in wing) return { refusal: wing };
      const last = wing[wing.length - 1];
      const d = Math.sqrt(game.euclideanDistSquared(last.tile(), tile));
      return {
        refusal: null,
        title: { key: "bombers", params: { count: wing.length, name } },
        detail: {
          key: "bombers_detail",
          params: { seconds: Math.ceil(d / BOMBER_SPEED / 10) },
        },
        warning: hitWarning(game, tile, BOMB_SPREAD, false),
      };
    }
    case "saturation": {
      if (breaksAlliance(game, me, UnitType.AtomBomb, tile)) {
        return no("ally_in_blast");
      }
      const { sent: count, stopped } = bombsAt(game, me, ui, tile);
      const { outer } = game.config().nukeMagnitudes(UnitType.AtomBomb);
      const own = ownLandInBlast(game, tile, outer);
      return {
        refusal: null,
        title: { key: "saturation", params: { count, name } },
        detail:
          bomb === null
            ? null
            : {
                key: "saturation_detail",
                params: {
                  gold: renderNumber(bulkCost(bomb, count)),
                  stopped: Math.min(stopped, count),
                  through: Math.max(0, count - stopped),
                },
              },
        warning:
          own.tiles > 0
            ? {
                key: "own_land",
                params: {
                  tiles: renderNumber(own.tiles),
                  buildings: own.buildings,
                },
              }
            : stopped < count
              ? null
              : stopped < MAX_BOMBS
                ? { key: "saturation_short", params: { need: stopped + 1 } }
                : { key: "saturation_hopeless", params: { stopped } },
      };
    }
    case "landing": {
      if (!hasShoreNear(game, tile)) return no("landing_inland");
      const troops = shareOfTroops(me, ui);
      if (troops < ONE_TROOP) return no("no_troops");
      return {
        refusal: null,
        title: { key: "landing", params: { name } },
        detail: {
          key: "landing_detail",
          params: {
            troops: renderTroops(troops),
            count: Math.min(LANDING_BOATS, freeBoats(game, me, tile)),
          },
        },
        warning: supportWarning(game, me, tile, ui),
      };
    }
    case "assault": {
      const sea = continentRefusal(game, me, tile);
      if (sea !== null) return { refusal: sea };
      const near = airBases(me);
      const sky = skyRefusal(game, tile, assaultBases(game, near, tile));
      const bases = assaultBases(
        game,
        near.filter((b) => skyOpen(game, b.tile())),
        tile,
      );
      if (bases.length === 0) {
        return { refusal: sky ?? airliftFar(game, me, tile) };
      }
      // Its nearest bases may be shut and others open: they go.
      if (!skyOpen(game, tile)) return { refusal: sky! };
      const room = bases.reduce((sum, b) => sum + airliftCapacity(b), 0);
      const troops = Math.min(room, shareOfTroops(me, ui));
      if (troops < ONE_TROOP) return no("no_troops");
      return {
        refusal: null,
        title: { key: "assault", params: { name } },
        detail: {
          key: "assault_detail",
          params: { troops: renderTroops(troops), count: bases.length },
        },
        warning: supportWarning(game, me, tile, ui),
      };
    }
  }
}

/** Boats look for a beach this far from the spot clicked, in steps along the
 *  map (SpatialQuery.closestReachableShore). */
const BEACH_REACH = 50;

/** Whether the owner of `tile` has a shore boats could look for from there. */
function hasShoreNear(game: GameView, tile: TileRef): boolean {
  const x0 = game.x(tile);
  const y0 = game.y(tile);
  const owner = game.ownerID(tile);
  for (let r = 0; r <= BEACH_REACH; r++) {
    for (let dx = -r; dx <= r; dx++) {
      const dy = r - Math.abs(dx);
      for (const y of dy === 0 ? [y0] : [y0 - dy, y0 + dy]) {
        if (!game.isValidCoord(x0 + dx, y)) continue;
        const t = game.ref(x0 + dx, y);
        if (game.ownerID(t) === owner && game.isShore(t)) return true;
      }
    }
  }
  return false;
}

/** The attacks a landing or an assault is chained to, those that can fire. */
export function supportFor(
  game: GameView,
  me: PlayerView,
  ui: UIState,
): Pick<StrikeOptions, "salvo" | "bombers"> {
  const asked = ui.strikeOptions ?? DEFAULT_STRIKE_OPTIONS;
  const can = (kind: "salvo" | "bombers") =>
    asked[kind] && orderStatus(game, me, kind).state === "ready";
  return { salvo: can("salvo"), bombers: can("bombers") };
}

/** An attack this one is chained to that has nothing within reach. */
function supportWarning(
  game: GameView,
  me: PlayerView,
  tile: TileRef,
  ui: UIState,
): Line | null {
  const options = supportFor(game, me, ui);
  const salvo =
    options.salvo &&
    (!isCoastal(game, tile) ||
      readySubmarines(game, me.units(UnitType.Submarine), tile).length === 0);
  const bombers = options.bombers && "key" in wingFor(game, me, tile);
  if (salvo && bombers) return { key: "no_support" };
  if (salvo) return { key: "no_salvo" };
  return bombers ? { key: "no_bombers" } : null;
}

/** What a salvo or bombs on `tile` would miss: there is no building to hit,
 *  or those there were struck lately and are safe for now. */
function hitWarning(
  game: GameView,
  tile: TileRef,
  spread: number,
  coastOnly: boolean,
): Line | null {
  const victim = game.owner(tile) as PlayerView;
  let wait = Infinity;
  for (const u of victim.units(...Structures.types)) {
    if (!u.isActive()) continue;
    if (game.euclideanDistSquared(u.tile(), tile) > spread * spread) continue;
    if (coastOnly && !isCoastal(game, u.tile())) continue;
    wait = Math.min(wait, shelterLeft(u.struckEnd(), game.ticks()));
    if (wait === 0) return null;
  }
  return wait === Infinity
    ? { key: "no_building" }
    : { key: "sheltered", params: { seconds: Math.ceil(wait / 10) } };
}

/** An order that can't be given at all, said as a refusal. */
export function statusRefusal(status: OrderStatus): Refusal {
  return {
    key: "",
    text: lineText("strikes.status", status.note),
    ...(status.buy === undefined ? {} : { buy: status.buy }),
  };
}

/** Reads `tile` for an armed airlift. */
export function aimAirlift(
  game: GameView,
  me: PlayerView,
  tile: TileRef,
  ui: UIState,
): AimReading {
  if (!game.isLand(tile)) return { refusal: { key: "airlift_on_sea" } };
  const plan = planAirlift(game, me, tile, shareOfTroops(me, ui));
  if ("key" in plan) return { refusal: plan };
  const owner = game.owner(tile);
  return {
    refusal: null,
    title:
      owner === me
        ? { key: "airlift_home" }
        : owner.isPlayer()
          ? {
              key: "airlift_on",
              params: { name: (owner as PlayerView).displayName() },
            }
          : { key: "airlift_free" },
    detail: {
      key: plan.full ? "troops_full" : "troops",
      params: { troops: renderTroops(plan.troops) },
    },
  };
}

/** Reads `tile` for an order to defend the coast there. */
export function aimDefence(
  game: GameView,
  me: PlayerView,
  tile: TileRef,
): AimReading {
  if (me.troops() < ONE_TROOP) return { refusal: { key: "no_troops" } };
  if (ownCoastNear(game, me, tile) === null) {
    return { refusal: { key: "defend_where" } };
  }
  return {
    refusal: null,
    title: { key: "defend" },
    detail: {
      key: "defend_detail",
      params: {
        count: defenceShips(game, me, tile).length,
        troops: renderTroops(defenceTroops(me)),
      },
    },
  };
}

/** Share of the army at home that runs to a threatened coast. */
export const DEFENCE_SHARE = 0.35;
/** A click this close to one of my shores (tiles) means that shore. */
export const DEFENCE_COAST_REACH = 30;
/** Most warships sent there, from this far (tiles) at most. */
export const DEFENCE_SHIPS = 8;
export const DEFENCE_RANGE = 700;

export function defenceTroops(me: PlayerView): number {
  return Math.floor(me.troops() * DEFENCE_SHARE);
}

/** My shore nearest `tile`, `reach` tiles away at most, or null. */
export function ownCoastNear(
  game: GameView,
  me: PlayerView,
  tile: TileRef,
  reach = DEFENCE_COAST_REACH,
  /** Looks at one tile in `step`, each way. */
  step = 1,
): TileRef | null {
  const x0 = game.x(tile);
  const y0 = game.y(tile);
  const mine = me.smallID();
  let best: TileRef | null = null;
  let bestD = Infinity;
  for (let dy = -reach; dy <= reach; dy += step) {
    for (let dx = -reach; dx <= reach; dx += step) {
      const d = dx * dx + dy * dy;
      if (d >= bestD || !game.isValidCoord(x0 + dx, y0 + dy)) continue;
      const t = game.ref(x0 + dx, y0 + dy);
      if (game.ownerID(t) !== mine || !game.isOceanShore(t)) continue;
      best = t;
      bestD = d;
    }
  }
  return best;
}

/** An enemy on its way to one of my coasts, or a carrier that covers it. */
export interface CoastThreat {
  tile: TileRef;
  name: string;
}

/** The worst of them: the boat with the most soldiers, else a carrier. */
export function coastThreat(
  game: GameView,
  me: PlayerView,
): CoastThreat | null {
  const mine = me.smallID();
  let worst: CoastThreat | null = null;
  let most = 0;
  for (const boat of game.units(UnitType.TransportShip)) {
    const tile = boat.targetTile();
    const owner = boat.owner();
    if (
      !boat.isActive() ||
      tile === undefined ||
      owner === me ||
      me.isFriendly(owner) ||
      game.ownerID(tile) !== mine ||
      boat.troops() <= most
    ) {
      continue;
    }
    most = boat.troops();
    worst = { tile, name: owner.displayName() };
  }
  if (worst !== null) return worst;
  for (const carrier of game.units(UnitType.AircraftCarrier)) {
    const owner = carrier.owner();
    if (owner === me || me.isFriendly(owner)) continue;
    if (!isCarrierInService(carrier)) continue;
    const tile = ownCoastNear(game, me, carrier.tile(), CARRIER_AIR_ZONE, 4);
    if (tile !== null) return { tile, name: owner.displayName() };
  }
  return null;
}

/** The warships that go and defend the coast at `sea`, nearest first. */
export function defenceShips(
  game: GameView,
  me: PlayerView,
  sea: TileRef,
): UnitView[] {
  return nearestUnits(game, built(me.units(UnitType.Warship)), sea)
    .filter(
      (u) => game.euclideanDistSquared(u.tile(), sea) <= DEFENCE_RANGE ** 2,
    )
    .slice(0, DEFENCE_SHIPS);
}

export function nearestUnits(
  game: GameView,
  units: readonly UnitView[],
  tile: TileRef,
): UnitView[] {
  return units
    .map((unit) => ({ unit, d: game.euclideanDistSquared(unit.tile(), tile) }))
    .sort((a, b) => a.d - b.d || a.unit.id() - b.unit.id())
    .map(({ unit }) => unit);
}

/**
 * Open sea at least `min` tiles off `tile` and `max` at most, the closest to
 * `from`, or null: where ships sent to a coast take station.
 */
export function seaNear(
  game: GameView,
  tile: TileRef,
  min: number,
  max: number,
  from: TileRef = tile,
): TileRef | null {
  const x0 = game.x(tile);
  const y0 = game.y(tile);
  const step = Math.max(1, Math.floor(max / 24));
  let best: TileRef | null = null;
  let bestD = Infinity;
  for (let dy = -max; dy <= max; dy += step) {
    for (let dx = -max; dx <= max; dx += step) {
      const d2 = dx * dx + dy * dy;
      if (d2 < min * min || d2 > max * max) continue;
      if (!game.isValidCoord(x0 + dx, y0 + dy)) continue;
      const t = game.ref(x0 + dx, y0 + dy);
      if (!game.isOcean(t)) continue;
      const d = game.euclideanDistSquared(t, from);
      if (d < bestD) {
        best = t;
        bestD = d;
      }
    }
  }
  return best;
}

/** A carrier sent to `tile`'s coast stops this far from it (tiles). */
const CARRIER_STATION = { min: 40, max: 90 };

/** My nearest carrier in service and the sea off `tile` it can go to. */
export function carrierTrip(
  game: GameView,
  me: PlayerView,
  tile: TileRef,
): { carrier: UnitView; sea: TileRef } | null {
  const carrier = nearestUnits(game, carriersInService(me), tile)[0];
  if (carrier === undefined) return null;
  const sea = seaNear(
    game,
    tile,
    CARRIER_STATION.min,
    CARRIER_STATION.max,
    carrier.tile(),
  );
  return sea === null ? null : { carrier, sea };
}
