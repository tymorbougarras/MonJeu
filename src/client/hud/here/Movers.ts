import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { renderTroops } from "@sovnation/engine-lib/Format";
import { isCarrierInService } from "@sovnation/engine-lib/game/Airlift";
import {
  ATOM_LEVELS,
  CARRIER_AIR_ZONE,
  CARRIER_FIGHTERS,
  SUBMARINE_RELOAD_SECONDS,
  TORPEDO_RANGE,
} from "@sovnation/engine-lib/game/Balance";
import {
  BOMBER_REARM_SECONDS,
  BOMBERS_PER_CARRIER,
  SALVO_RANGE,
} from "@sovnation/engine-lib/game/StrikeRules";
import type { OfIconName } from "../../components/OfIcon";
import { chroniclerOf } from "../../story/Recorder";
import { shipLabel } from "../../story/ShipNames";
import { storyLang } from "../../story/Words";
import { translateText } from "../../Utils";
import { PlayerView, type GameView, type UnitView } from "../../view";
import { reachOf } from "../PointedAt";
import {
  farFrom,
  isOurs,
  isReplay,
  line,
  type Line,
  type Look,
  type Sheet,
} from "./Look";
import { whereIs } from "./Where";

/** Speeds of the planes that go straight to where they land (tiles a tick). */
const CARGO_SPEED = 2;
const AIRLIFT_SPEED = 1.5;

interface Kind {
  /** Under unit_type in the language files. */
  name: string;
  icon: OfIconName;
  /** What is true of this one, and what the player may want to know. */
  tell(unit: UnitView, look: Look): Pick<Sheet, "lines" | "more">;
}

/**
 * What moves, under the cursor or a few pixels from it: ships, planes,
 * trains, missiles. The nearest wins, except that the one the card already
 * shows stays until another is clearly nearer.
 */
export function moverAt(look: Look): Sheet | null {
  const found = unitUnder(look);
  return found === null ? null : moverSheet(found, look);
}

/** The card of a unit that moves. */
export function moverSheet(unit: UnitView, look: Look): Sheet {
  const kind = KINDS[unit.type()]!;
  // A replay keeps of a ship its place and its hull, not what it is up to.
  const known = !isReplay(look.game);
  const { lines, more } = known
    ? kind.tell(unit, look)
    : { lines: [], more: [] };
  const name = translateText(`unit_type.${kind.name}`);
  // A ship that made its name, or is on its way to one.
  const hero = chroniclerOf(look.game)?.hero(unit.id());
  const fame: Line[] = [];
  if (hero !== undefined && hero.sunk > 0) {
    fame.push({
      icon: "medal",
      text: translateText("unit_info.sunk", { count: hero.sunk }),
      tone: "gold",
    });
  }
  if (hero !== undefined && hero.transports > 0) {
    fame.push({
      icon: "boat",
      text: translateText("unit_info.boats_sunk", { count: hero.transports }),
      tone: "gold",
    });
  }
  const most = !unit.hasHealth() ? 0 : known ? unit.maxHealth() : Infinity;
  return {
    key: `u${unit.id()}`,
    icon: kind.icon,
    title: hero?.name ? shipLabel(hero.name, storyLang()) : name,
    kind: hero?.name ? name : undefined,
    owner: unit.owner(),
    meter:
      most > 1
        ? {
            share: known
              ? Math.max(0, Math.min(1, unit.health() / most))
              : null,
            label: `${Math.round(unit.health())}`,
          }
        : undefined,
    lines: [...lines, ...fame.slice(0, 1)],
    more: [...fame.slice(1), ...more],
  };
}

function unitUnder(look: Look): UnitView | null {
  const { game, me, scale, before, view, x, y } = look;
  let best: UnitView | null = null;
  let bestD = Infinity;
  for (const type of MOVERS) {
    const reach = reachOf(type, scale);
    for (const unit of game.units(type)) {
      if (!unit.isActive() || isSecret(unit, me)) continue;
      const at = view?.drawnAt(unit.id());
      let d = at ? Math.hypot(at.x - x, at.y - y) : farFrom(look, unit.tile());
      if (d >= reach) continue;
      if (before === `u${unit.id()}`) d *= 0.7;
      if (d < bestD) {
        best = unit;
        bestD = d;
      }
    }
  }
  return best;
}

/** A submarine under water stays secret from its enemies, as on the map. */
export function isSecret(unit: UnitView, me: PlayerView | null): boolean {
  if (unit.type() !== UnitType.Submarine) return false;
  // A replay hides nothing, and does not know.
  if ((unit as Partial<UnitView>).targetable === undefined) return false;
  if (unit.targetable()) return false;
  return me === null || !isOurs(me, unit.owner());
}

// ---------------------------------------------------------------------------
// Where they go
// ---------------------------------------------------------------------------

/** Seconds until a ship that follows a drawn route is at its end. */
function secondsAtSea(game: GameView, unit: UnitView): number | null {
  const plan = game.motionPlans?.().get(unit.id());
  if (plan === undefined || plan.path.length <= 1) return null;
  const end = plan.startTick + (plan.path.length - 1) * plan.ticksPerStep;
  return Math.max(0, Math.ceil((end - game.ticks()) / 10));
}

/** The same for a plane, which flies straight. */
function secondsInAir(
  game: GameView,
  unit: UnitView,
  to: TileRef | undefined,
  speed: number,
): number | null {
  if (to === undefined) return null;
  const far = Math.sqrt(game.euclideanDistSquared(unit.tile(), to));
  return Math.ceil(far / speed / 10);
}

const landlord = (game: GameView, tile: TileRef): PlayerView | null => {
  const owner = game.owner(tile);
  return owner instanceof PlayerView || owner.isPlayer()
    ? (owner as PlayerView)
    : null;
};

/** "Port d'arrivée : France", with the time left; or that it goes home. */
function tradeRoute(
  unit: UnitView,
  look: Look,
  left: number | null,
  words: "port" | "airport",
): Pick<Sheet, "lines" | "more"> {
  const { game, me } = look;
  const lines: Line[] = [];
  const more: Line[] = [];
  const target = targetOf(game, unit);
  if (target === null) return { lines, more };
  const to = target.owner();
  if (to === unit.owner()) {
    lines.push(line("chevron-right", `trade.home_${words}`, {}, { left }));
  } else {
    lines.push(
      line("chevron-right", `trade.to_${words}`, {}, { who: to, left }),
    );
    lines.push(
      me !== null && (unit.owner() === me || to === me)
        ? line("gold", "trade.pays_you", {}, { tone: "gold" })
        : line("gold", "trade.pays_both"),
    );
  }
  const where = whereIs(game, target.tile());
  if (where !== null) more.push(line("pin", `trade.at_${words}`, { where }));
  return { lines, more };
}

function targetOf(game: GameView, unit: UnitView): UnitView | null {
  const id = unit.targetUnitId();
  const target = id === undefined ? undefined : game.unit(id);
  return target?.isActive() ? target : null;
}

/** The soldiers aboard, where they land and when. */
function troopsAboard(
  unit: UnitView,
  look: Look,
  left: number | null,
  words: "boat" | "plane",
): Pick<Sheet, "lines" | "more"> {
  const { game, me } = look;
  const lines: Line[] = [
    line("troops", "troops.aboard", { n: renderTroops(unit.troops()) }),
  ];
  const more: Line[] = [];
  const to = unit.targetTile();
  if (words === "boat" && unit.transportShipState().isRetreating) {
    lines.push(line("back", "troops.back", {}, { left }));
    return { lines, more };
  }
  if (to === undefined) return { lines, more };
  const host = landlord(game, to);
  if (host === null) {
    lines.push(line("chevron-right", "troops.on_free_land", {}, { left }));
  } else if (host === unit.owner()) {
    lines.push(line("chevron-right", "troops.at_home", {}, { left }));
  } else {
    const against = host === me && !isOurs(me, unit.owner());
    lines.push(
      line(
        against ? "warning" : "chevron-right",
        `troops.lands_${words}`,
        {},
        { who: host, left, tone: against ? "bad" : undefined },
      ),
    );
  }
  const where = whereIs(game, to);
  if (where !== null) more.push(line("pin", "troops.where", { where }));
  return { lines, more };
}

/** Where a bomb falls: the map draws the ring for everyone. */
function falls(unit: UnitView, look: Look): Line[] {
  const { game, me } = look;
  const to = unit.targetTile();
  if (to === undefined) return [];
  const host = landlord(game, to);
  const lines: Line[] = [];
  if (host !== null) {
    lines.push(
      line(
        "target",
        "bomb.on",
        {},
        {
          who: host,
          tone: host === me ? "bad" : undefined,
        },
      ),
    );
  } else if (!game.isLand(to)) {
    lines.push(line("target", "bomb.on_sea"));
  } else {
    lines.push(line("target", "bomb.on_free_land"));
  }
  const where = whereIs(game, to);
  if (where !== null) lines.push(line("pin", "bomb.where", { where }));
  return lines;
}

// ---------------------------------------------------------------------------
// One by one
// ---------------------------------------------------------------------------

const KINDS: Partial<Record<UnitType, Kind>> = {
  [UnitType.TradeShip]: {
    name: "trade_ship",
    icon: "trade-ship",
    tell(unit, look) {
      const plan = look.game.motionPlans?.().get(unit.id());
      const { lines, more } = tradeRoute(
        unit,
        look,
        secondsAtSea(look.game, unit),
        "port",
      );
      if (plan !== undefined && plan.path.length === 1) {
        lines.unshift(line("snowflake", "trade.icebound", {}, { tone: "bad" }));
      }
      return { lines, more };
    },
  },
  [UnitType.TransportShip]: {
    name: "boat",
    icon: "boat",
    tell: (unit, look) =>
      troopsAboard(unit, look, secondsAtSea(look.game, unit), "boat"),
  },
  [UnitType.Warship]: {
    name: "warship",
    icon: "warship",
    tell(unit, look) {
      const lines = [shipState(unit)];
      const rank = unit.veterancy();
      const more: Line[] = [];
      if (rank > 0) {
        const extra = look.game.config().warshipVeterancyHealthBonus() * rank;
        more.push(line("star", "ship.veteran", { n: rank, extra }));
      }
      more.push(line("target", "ship.guns"));
      return { lines, more };
    },
  },
  [UnitType.AircraftCarrier]: {
    name: "aircraft_carrier",
    icon: "carrier",
    tell(unit, { game, me }) {
      const lines: Line[] = [];
      if (isCarrierInService(unit)) {
        lines.push(
          unit.isInCombat()
            ? line("sword", "ship.fighting", {}, { tone: "bad" })
            : line("eye", "ship.on_watch"),
        );
        lines.push(
          line("fighter", "carrier.zone", {
            n: based(game, UnitType.FighterJet, unit),
            of: CARRIER_FIGHTERS,
            range: CARRIER_AIR_ZONE,
          }),
        );
      } else {
        lines.push(
          line(
            "wrench",
            "carrier.closed",
            {},
            {
              tone: "bad",
            },
          ),
        );
      }
      const more: Line[] = [];
      // Below deck, only its own side counts them.
      const bombers = isOurs(me, unit.owner())
        ? based(game, UnitType.Bomber, unit)
        : 0;
      if (bombers > 0) {
        more.push(
          line("bomber", "carrier.bombers", {
            n: bombers,
            of: BOMBERS_PER_CARRIER,
          }),
        );
      }
      more.push(line("airlift", "carrier.landings"));
      more.push(line("wrench", "carrier.repairs"));
      return { lines, more };
    },
  },
  [UnitType.Submarine]: {
    name: "submarine",
    icon: "submarine",
    tell(unit, { game, me }) {
      const lines: Line[] = [];
      const ours = isOurs(me, unit.owner());
      if (!unit.targetable()) {
        lines.push(line("waves", "sub.hidden", {}, { tone: "good" }));
      } else {
        lines.push(
          line(
            "eye",
            ours ? "sub.seen" : "sub.seen_enemy",
            {},
            {
              tone: ours ? "bad" : undefined,
            },
          ),
        );
      }
      // How far its reload is, only its own side knows.
      if (ours) {
        const left = secondsToReload(game, unit, SUBMARINE_RELOAD_SECONDS);
        lines.push(
          left > 0
            ? line("hourglass", "sub.reloading", {}, { left })
            : line("target", "sub.ready", { range: SALVO_RANGE }),
        );
      }
      return {
        lines,
        more: [line("target", "sub.torpedoes", { range: TORPEDO_RANGE })],
      };
    },
  },
  [UnitType.FighterJet]: {
    name: "fighter_jet",
    icon: "fighter",
    tell(unit, { game }) {
      const base = targetOf(game, unit);
      return {
        lines: [line("carrier", base === null ? "fighter.free" : "fighter.of")],
        more: [line("shield", "fighter.does", { range: CARRIER_AIR_ZONE })],
      };
    },
  },
  [UnitType.CargoPlane]: {
    name: "cargo_plane",
    icon: "plane",
    tell: (unit, look) =>
      tradeRoute(
        unit,
        look,
        secondsInAir(
          look.game,
          unit,
          targetOf(look.game, unit)?.tile(),
          CARGO_SPEED,
        ),
        "airport",
      ),
  },
  [UnitType.TransportPlane]: {
    name: "transport_plane",
    icon: "airlift",
    tell: (unit, look) =>
      troopsAboard(
        unit,
        look,
        secondsInAir(look.game, unit, unit.targetTile(), AIRLIFT_SPEED),
        "plane",
      ),
  },
  [UnitType.Bomber]: {
    name: "bomber",
    icon: "bomber",
    tell(unit, look) {
      const { game, me } = look;
      const base = targetOf(game, unit);
      if (!unit.targetable()) {
        const left = isOurs(me, unit.owner())
          ? secondsToReload(game, unit, BOMBER_REARM_SECONDS)
          : 0;
        return {
          lines: [
            left > 0
              ? line("hourglass", "bomber.rearming", {}, { left })
              : line(
                  base?.type() === UnitType.AircraftCarrier
                    ? "carrier"
                    : "airport",
                  "bomber.parked",
                ),
          ],
          more: [line("explosion", "bomber.does")],
        };
      }
      const to = unit.targetTile();
      const host = to === undefined ? null : landlord(game, to);
      // Where it goes, only its side knows, and whoever it comes for.
      const known = isOurs(me, unit.owner()) || (host !== null && host === me);
      return {
        lines:
          to === undefined
            ? [line("back", "bomber.home")]
            : known && host !== null
              ? [
                  line(
                    "target",
                    "bomber.to",
                    {},
                    {
                      who: host,
                      tone: host === me ? "bad" : undefined,
                    },
                  ),
                ]
              : [line("target", "bomber.out")],
        more: [line("explosion", "bomber.does")],
      };
    },
  },
  [UnitType.Train]: {
    name: "train",
    icon: "train",
    tell(unit, look) {
      const { game } = look;
      const target = targetOf(game, unit);
      const lines: Line[] = [];
      const more: Line[] = [];
      if (target !== null) {
        const where = whereIs(game, target.tile());
        const name = translateText(`unit_type.${stationName(target.type())}`);
        lines.push(
          where === null
            ? line("chevron-right", "train.to", { station: name })
            : line("chevron-right", "train.to_place", { station: name, where }),
        );
        if (target.owner() !== unit.owner()) {
          more.push(line("land", "train.abroad", {}, { who: target.owner() }));
        }
      }
      lines.push(line("gold", "train.pays"));
      return { lines, more };
    },
  },
  [UnitType.Army]: {
    name: "army",
    icon: "army",
    tell: (unit) => ({
      lines: [
        line("troops", "troops.in_army", { n: renderTroops(unit.troops()) }),
      ],
      more: [],
    }),
  },
  [UnitType.AtomBomb]: bomb("atom_bomb", "atom-bomb"),
  [UnitType.HydrogenBomb]: bomb("hydrogen_bomb", "hydrogen-bomb"),
  [UnitType.MIRV]: bomb("mirv", "mirv"),
  [UnitType.MIRVWarhead]: bomb("mirv", "mirv"),
  [UnitType.CruiseMissile]: bomb("cruise_missile", "salvo"),
  [UnitType.EmpMissile]: bomb("emp_missile", "emp-missile"),
};

function bomb(name: string, icon: OfIconName): Kind {
  return {
    name,
    icon,
    tell(unit, look) {
      const [first, ...rest] = falls(unit, look);
      const radius = (() => {
        switch (unit.type()) {
          case UnitType.AtomBomb:
          case UnitType.HydrogenBomb:
            return look.game.config().nukeMagnitudes(unit.type()).outer;
          default:
            return null;
        }
      })();
      const more = [...rest];
      if (radius !== null) {
        more.push(
          unit.type() === UnitType.AtomBomb
            ? line("explosion", "bomb.radius_atom", {
                n: radius,
                levels: ATOM_LEVELS,
              })
            : line("explosion", "bomb.radius", { n: radius }),
        );
      }
      return { lines: first === undefined ? [] : [first], more };
    },
  };
}

const stationName = (type: UnitType): string =>
  type === UnitType.Port
    ? "port"
    : type === UnitType.Factory
      ? "factory"
      : "city";

function shipState(unit: UnitView): Line {
  const { state } = unit.warshipState();
  if (state === "docked") return line("wrench", "ship.docked");
  if (state === "retreating") return line("back", "ship.going_home");
  return unit.isInCombat()
    ? line("sword", "ship.fighting", {}, { tone: "bad" })
    : line("eye", "ship.on_watch");
}

/** Until the last thing it fired is replaced; 0 when it is. */
function secondsToReload(
  game: GameView,
  unit: UnitView,
  seconds: number,
): number {
  const [fired] = unit.missileTimerQueue();
  if (fired === undefined) return 0;
  return Math.max(0, Math.ceil(seconds - (game.ticks() - fired) / 10));
}

/** How many planes of that kind a carrier or an airport has. */
export function based(game: GameView, type: UnitType, base: UnitView): number {
  let n = 0;
  for (const plane of game.units(type)) {
    if (plane.isActive() && plane.targetUnitId() === base.id()) n++;
  }
  return n;
}

/** What the cursor finds moving. */
const MOVERS = Object.keys(KINDS) as UnitType[];
