import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { Structures, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { renderNumber, renderTroops } from "@sovnation/engine-lib/Format";
import {
  AIRLIFT_RANGE,
  airliftCapacity,
} from "@sovnation/engine-lib/game/Airlift";
import {
  DEFENSE_POST_LOSS_MULT,
  DEFENSE_POST_SLOW_MULT,
  TROOPS_PER_LAND,
} from "@sovnation/engine-lib/game/Balance";
import {
  blockader,
  BLOCKADE_RANGE,
  BLOCKADE_TYPES,
} from "@sovnation/engine-lib/game/Blockade";
import {
  COASTAL_STRIP_WIDTH,
  coastalBatteryRange,
} from "@sovnation/engine-lib/game/CoastalBattery";
import {
  hasLevels,
  isResourceType,
  RESOURCES,
} from "@sovnation/engine-lib/game/Resources";
import { spawnImmunityBlocksAttack } from "@sovnation/engine-lib/game/SpawnImmunity";
import { BOMBERS_PER_AIRPORT_LEVEL } from "@sovnation/engine-lib/game/StrikeRules";
import { WORLD_EVENTS } from "@sovnation/engine-lib/game/WorldEvents";
import type { OfIconName } from "../../components/OfIcon";
import { renderDecimal, renderPercent } from "../../Utils";
import type { GameView, PlayerView, UnitView } from "../../view";
import { BRIDGE_HALF, bridgeAt } from "../BridgeAt";
import { BUILD_CATEGORIES } from "../BuildCategories";
import { roundNumber } from "../BuildFacts";
import { canGrow, growthGain, nextStage, stageName } from "../BuildingGrowth";
import { growthPrice } from "../GrowthPrice";
import { beingBuilt, iceAround } from "../Refusal";
import { harvestLine } from "./Harvest";
import {
  farFrom,
  isOurs,
  line,
  say,
  type Line,
  type Look,
  type Sheet,
} from "./Look";
import { based } from "./Movers";
import { eventsAt } from "./Weather";
import { whereIs } from "./Where";

/** The silhouette of each building, as in the build bar. */
const ICONS = new Map<UnitType, OfIconName>(
  BUILD_CATEGORIES.flatMap(({ items }) =>
    items.map(({ type, icon }) => [type, icon] as const),
  ),
);

/** The building the cursor is on: its token, its houses, or its own tile. */
export function buildingAt(look: Look): Sheet | null {
  const unit = buildingUnder(look);
  return unit === null ? null : buildingSheet(unit, look);
}

function buildingUnder(look: Look): UnitView | null {
  const { game, view, x, y, scale } = look;
  const id = view?.buildingAt(x, y) ?? null;
  const drawn = id === null ? undefined : game.unit(id);
  if (drawn?.isActive()) return drawn;
  // A bridge has no token: it is what it is drawn as, from bank to bank.
  const wide = Math.max(BRIDGE_HALF, 8 / Math.max(scale, 1e-3));
  const bridge = bridgeAt(game, x, y, wide);
  if (bridge !== null) return bridge;
  // Its own tile counts even before its picture is there; where nothing tells
  // what is drawn, whatever stands a few pixels away.
  const reach = view !== null ? 1 : Math.max(2, 14 / Math.max(scale, 1e-3));
  let best: UnitView | null = null;
  let bestD = reach;
  for (const { unit } of game.nearbyUnits(
    look.tile,
    reach,
    Structures.types,
    undefined,
    true,
  )) {
    const d = farFrom(look, unit.tile());
    if (d < bestD && unit.isActive()) {
      best = unit;
      bestD = d;
    }
  }
  return best;
}

/** The card of a building. */
export function buildingSheet(unit: UnitView, look: Look): Sheet {
  const { game } = look;
  const type = unit.type();
  const stopped = stopLine(game, unit);
  const { now, more } = tell(unit, look);
  const grows = growthLines(unit, look);
  return {
    key: `b${unit.id()}`,
    icon: ICONS.get(type) ?? "build",
    title: stageName(type, unit.level()),
    kind: hasLevels(type) ? say("level", { n: unit.level() }) : undefined,
    owner: unit.owner(),
    where: whereIs(game, unit.tile()),
    lines: [...(stopped === null ? [] : [stopped]), ...now, ...grows.now],
    more: [...grows.more, ...more],
  };
}

/** What it costs me to make it larger; then what that brings, and the name it
 *  is on its way to. */
function growthLines(
  unit: UnitView,
  { game, me }: Look,
): { now: Line[]; more: Line[] } {
  const none = { now: [], more: [] };
  if (me === null || unit.owner() !== me || !canGrow(unit)) return none;
  const price = growthPrice(me, unit);
  if (price === null) return none;
  const next = nextStage(unit.type(), unit.level());
  const pays = me.gold() >= price;
  return {
    now: [
      line(
        "upgrade",
        "building.grow",
        { price: renderNumber(price) },
        { tone: pays ? "gold" : "quiet" },
      ),
    ],
    more: [
      line("plus", "building.grow_gives", {
        gain: growthGain(game, me, unit, 1),
      }),
      ...(next === null
        ? []
        : [
            line("upgrade", "building.grow_next", {
              name: next.name,
              n: next.steps,
            }),
          ]),
    ],
  };
}

/** Being built, or out of service, for how long and why. */
function stopLine(game: GameView, unit: UnitView): Line | null {
  if (beingBuilt(unit)) {
    const takes = game.config().unitInfo(unit.type()).constructionDuration ?? 0;
    const left = Math.ceil((unit.createdAt() + takes - game.ticks()) / 10);
    return line(
      "build",
      "building.works",
      {},
      {
        left: left > 0 ? left : null,
      },
    );
  }
  const off = unit.secondsOff();
  if (off <= 0) return null;
  if (unit.owner().isMercenary()) {
    return line("warning", "building.unmanned", {}, { tone: "bad" });
  }
  // Without power (an EMP missile, a cyberattack), or struck, or just taken.
  return line(
    unit.isDisabled() ? "bolt" : "warning",
    unit.isDisabled() ? "building.cut" : "building.off",
    {},
    { tone: "bad", left: off },
  );
}

/** What it brought, or that it brings nothing. */
function earned(unit: UnitView, { game, log }: Look): Line[] {
  const got = log?.earned(unit.tile(), unit.owner().id()) ?? null;
  if (got === null) return [];
  const { gold, minutes } = got;
  if (gold > 0) {
    return [
      line(
        "gold",
        "building.earned",
        { gold: roundNumber(gold), n: minutes },
        { tone: "gold" },
      ),
    ];
  }
  const age = game.ticks() - unit.createdAt();
  return minutes >= 5 && age >= 5 * 600
    ? [
        line(
          "gold",
          "building.earned_nothing",
          { n: minutes },
          { tone: "warn" },
        ),
      ]
    : [];
}

/** What the building does now, and what else there is to know. */
function tell(unit: UnitView, look: Look): { now: Line[]; more: Line[] } {
  const { game, me } = look;
  const type = unit.type();
  const owner = unit.owner();
  const config = game.config();
  const works = !unit.isUnderConstruction();
  const ours = isOurs(me, owner);
  if (isResourceType(type)) {
    const gold = roundNumber(RESOURCES[type].goldPerTick * 600);
    return {
      now: works
        ? [line("gold", "building.pays", { gold }, { tone: "gold" })]
        : [],
      more: [line("land", "building.resource_taken")],
    };
  }
  switch (type) {
    case UnitType.City: {
      const now: Line[] = [];
      const troops = troopsOfCity(game, unit);
      if (works && troops !== null) {
        now.push(
          line("troops", "city.troops", { troops: renderTroops(troops) }),
        );
      }
      if (owner.levied?.() !== null && owner.levied?.() !== undefined) {
        now.push(line("sword", "city.levied", {}, { tone: "warn" }));
      } else now.push(...earned(unit, look));
      return {
        now,
        more: [
          unit.hasTrainStation()
            ? line("train", "city.trains")
            : line("train", "city.no_trains"),
        ],
      };
    }
    case UnitType.Port: {
      const shut = works ? portShut(unit, look) : null;
      return {
        now: [...(shut === null ? [] : [shut]), ...earned(unit, look)],
        more: [
          line("trade-ship", "port.trade"),
          ...(unit.hasTrainStation() ? [line("train", "city.trains")] : []),
        ],
      };
    }
    case UnitType.Airport: {
      const now: Line[] = [];
      const shut = works ? airportShut(unit, look) : null;
      if (shut !== null) now.push(shut);
      now.push(...earned(unit, look));
      if (ours) {
        now.push(
          line("bomber", "airport.bombers", {
            n: based(game, UnitType.Bomber, unit),
            of: BOMBERS_PER_AIRPORT_LEVEL * unit.level(),
          }),
        );
      }
      return {
        now,
        more: [
          line("airlift", "airport.airlift", {
            troops: renderTroops(airliftCapacity(unit)),
            range: AIRLIFT_RANGE,
          }),
        ],
      };
    }
    case UnitType.Factory:
      return {
        now: works ? [line("train", "factory.trains")] : [],
        more: [
          line("road", "factory.reach", {
            range: config.trainStationMaxRange(),
          }),
        ],
      };
    case UnitType.Farm: {
      const more = config.farmRegenMultiplier(owner) - 1;
      const harvest = works ? harvestLine(unit, look) : null;
      const now = harvest === null ? [] : [harvest];
      if (works && more > 0) {
        const percent = renderPercent(more * 100, 0);
        now.push(line("troops", "farm.all", { percent }));
      }
      return { now, more: [line("info", "farm.less")] };
    }
    case UnitType.DefensePost:
      return {
        now: works
          ? [
              line("shield", "post.losses", {
                times: renderDecimal(DEFENSE_POST_LOSS_MULT, 1),
                range: config.defensePostRange(),
              }),
            ]
          : [],
        more: [
          line("hourglass", "post.slow", {
            times: renderDecimal(DEFENSE_POST_SLOW_MULT, 1),
          }),
          line("warship", "post.no_ships"),
        ],
      };
    case UnitType.SAMLauncher:
      return {
        now: works
          ? [
              line("shield", "sam.range", {
                range: config.samRange(unit.level()),
              }),
              loaded(game, unit, config.SAMCooldown(), "sam"),
            ]
          : [],
        more: [line("info", "sam.stops")],
      };
    case UnitType.MissileSilo:
      return {
        now: works ? [loaded(game, unit, config.SiloCooldown(), "silo")] : [],
        more: [
          line("hourglass", "silo.reload", {
            seconds: config.SiloCooldown() / 10,
          }),
        ],
      };
    case UnitType.CoastalBattery:
      return {
        now: works
          ? [
              line("shield", "battery.coast", {
                range: coastalBatteryRange(unit.level()),
              }),
              line("boat", "battery.landings"),
            ]
          : [],
        more: [
          line("warship", "battery.ships", { range: COASTAL_STRIP_WIDTH }),
          line("gold", "battery.toll"),
        ],
      };
    case UnitType.MilitaryBridge:
      return {
        now: works ? [crossing(game, unit)] : [],
        more: [
          line("team", "bridge.both"),
          line("warship", "bridge.ships_pass"),
        ],
      };
    default:
      return { now: [], more: [] };
  }
}

/** Who gets over a bridge now: nobody while the two banks are friends or at
 *  peace, nor when a fire or a sandstorm closes one of them. */
function crossing(game: GameView, bridge: UnitView): Line {
  const ends = [bridge.tile(), bridge.targetTile() ?? bridge.tile()];
  const [a, b] = ends.map((t) => game.owner(t));
  if (a !== b && a.isPlayer() && b.isPlayer()) {
    const [one, other] = [a as PlayerView, b as PlayerView];
    if (one.isFriendly(other)) return line("alliance", "bridge.friends");
    const left = Math.ceil((one.peaceUntil(other) - game.ticks()) / 10);
    if (left > 0) return line("peace", "bridge.barred", {}, { left });
  }
  for (const end of ends) {
    if (game.closedGround(end) === null) continue;
    const event = game.seasonEventAt(end);
    const left =
      event === null ? null : Math.ceil((event.until - game.ticks()) / 10);
    return line("lock", "bridge.shut", {}, { tone: "warn", left });
  }
  return line(
    "swap",
    ends.some((t) => game.isKeptDry(t)) ? "bridge.dry" : "bridge.joins",
  );
}

/** Missiles ready to go, and when the next one is. */
function loaded(
  game: GameView,
  unit: UnitView,
  takes: number,
  words: "sam" | "silo",
): Line {
  const queue = unit.missileTimerQueue();
  const all = unit.level();
  const ready = Math.max(0, all - queue.length);
  const next =
    queue.length === 0
      ? null
      : Math.max(
          1,
          Math.ceil((Math.min(...queue) + takes - game.ticks()) / 10),
        );
  return ready === 0
    ? line("hourglass", `${words}.reloading`, {}, { left: next })
    : line(
        words === "sam" ? "target" : "atom-bomb",
        all === 1 ? `${words}.ready_one` : `${words}.ready`,
        { n: ready, of: all },
        { left: next },
      );
}

/**
 * How many soldiers a city makes room for: a nation of an easy game holds
 * fewer than its cities would give a player.
 */
function troopsOfCity(game: GameView, city: UnitView): number | null {
  const config = game.config();
  const owner = city.owner();
  const plain =
    2 * (Math.pow(owner.numTilesOwned(), 0.6) * TROOPS_PER_LAND + 50_000);
  const share = config.maxTroopsWithoutCities(owner) / plain;
  // A test panel's bottomless army is not a city's doing.
  if (!(share > 0) || share > 2) return null;
  return config.cityTroopIncrease() * city.level() * share;
}

/** Why no ship leaves a port, or null. */
function portShut(port: UnitView, look: Look): Line | null {
  const { game } = look;
  const owner = port.owner();
  const at = port.tile();
  const embargo = owner.influenceOf?.("embargo") ?? null;
  if (embargo !== null) {
    return line(
      "embargo",
      "port.embargo",
      {},
      {
        tone: "bad",
        left: secondsTo(game, embargo.until),
      },
    );
  }
  for (const { kind, endAt } of eventsAt(game, at)) {
    if (WORLD_EVENTS[kind].closesPorts !== true) continue;
    return line(
      "lock",
      "port.closed",
      {},
      {
        tone: "bad",
        left: secondsTo(game, endAt),
      },
    );
  }
  if (game.config().seasons() && iceAround(game, at, 2)) {
    return line("snowflake", "port.ice", {}, { tone: "bad" });
  }
  const by = blockaderOf(game, port);
  return by === null
    ? null
    : line("warship", "port.blockade", {}, { tone: "bad", who: by });
}

function airportShut(airport: UnitView, { game }: Look): Line | null {
  const embargo = airport.owner().influenceOf?.("embargo") ?? null;
  if (embargo !== null) {
    return line(
      "embargo",
      "port.embargo",
      {},
      {
        tone: "bad",
        left: secondsTo(game, embargo.until),
      },
    );
  }
  for (const { kind, endAt } of eventsAt(game, airport.tile())) {
    if (WORLD_EVENTS[kind].groundsAir !== true) continue;
    return line(
      "cloud",
      "airport.grounded",
      {},
      {
        tone: "bad",
        left: secondsTo(game, endAt),
      },
    );
  }
  return null;
}

const secondsTo = (game: GameView, tick: number): number =>
  Math.max(1, Math.ceil((tick - game.ticks()) / 10));

/**
 * Whose ships close a port, by the engine's rule (engine/execution/
 * PortBlockade.ts). A port on a lake is left out: this side does not know
 * which waters are one.
 */
function blockaderOf(game: GameView, port: UnitView): PlayerView | null {
  const at: TileRef = port.tile();
  if (!game.isOceanShore(at)) return null;
  const owner = port.owner();
  const ships = game
    .nearbyUnits(at, BLOCKADE_RANGE, BLOCKADE_TYPES)
    .map(({ unit }) => unit as unknown as UnitView)
    .filter(
      (ship) =>
        ship.isActive() &&
        !ship.isUnderConstruction() &&
        game.isOcean(ship.tile()) &&
        // Without oil it closes nothing: it is on its way home.
        (ship.owner().influenceOf?.("embargo")?.progress ?? 0) === 0,
    )
    .sort((a, b) => a.id() - b.id());
  // Only a country at war with its owner closes it. A nation's wars with
  // another aren't known here: of those two, nothing is said.
  return blockader<PlayerView>(ships, (p) => {
    if (p === owner || p.isFriendly(owner)) return "defender";
    const isRival = p.team() !== null && owner.team() !== null;
    const isAtWar = p.isAtWarWith(owner) || owner.isAtWarWith(p);
    return (isAtWar || isRival) && !spawnImmunityBlocksAttack(p, owner, game)
      ? "hostile"
      : "neutral";
  });
}
